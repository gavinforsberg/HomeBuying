use rusqlite::{params, Connection, TransactionBehavior};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::{
    fs,
    io::{self, Write},
    path::{Path, PathBuf},
    time::Duration,
};

pub const MAX_BYTES: usize = 5_000_000;
const DATABASE: &str = "hearth.sqlite3";
const STORAGE_ERROR: &str =
    "Could not access the local SQLite database. Check the data folder and available disk space.";
pub const CONFLICT: &str =
    "Another copy of Hearth saved newer changes. Export this window’s edits, then reopen the app.";
const INVALID: &str = "This budget contains invalid or unsupported data.";
type Result<T> = std::result::Result<T, String>;

fn db_error(_: rusqlite::Error) -> String {
    STORAGE_ERROR.to_owned()
}
fn invalid<T>(_: T) -> String {
    INVALID.to_owned()
}

#[derive(Debug, Serialize)]
pub struct Load {
    pub document: Option<String>,
    pub revision: i64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Save {
    pub revision: i64,
    pub backup_warning: bool,
}

#[derive(Debug, Serialize, Deserialize)]
struct Budget {
    format: String,
    version: u32,
    active: usize,
    plans: Vec<Plan>,
}

#[derive(Debug, Serialize, Deserialize)]
struct Plan {
    name: String,
    expenses: Vec<Expense>,
    // These fields belong to the shared, versioned Illinois calculator.
    // Preserve inputs (including unknowns) rather than storing derived totals.
    #[serde(flatten)]
    inputs: Map<String, Value>,
}

#[derive(Debug, Serialize, Deserialize)]
struct Expense {
    name: String,
    group: String,
    amount: Option<f64>,
    enabled: bool,
}

impl Budget {
    fn validate(&self) -> Result<()> {
        if self.format != "hearth-il"
            || self.version != 1
            || self.plans.len() > 50
            || self.active >= self.plans.len()
        {
            return Err(INVALID.into());
        }
        for plan in &self.plans {
            if plan.name.trim().is_empty()
                || plan.name.encode_utf16().count() > 64
                || plan.expenses.len() > 200
                || !plan.inputs.contains_key("price")
                || !plan.inputs.contains_key("incomeMode")
                || plan.inputs.values().any(|v| v.is_object() || v.is_array())
            {
                return Err(INVALID.into());
            }
            for e in &plan.expenses {
                if !matches!(e.group.as_str(), "living" | "utilities" | "debt")
                    || e.name.encode_utf16().count() > 64
                    || e.amount.is_some_and(|v| {
                        !(0.0..=999999999.0).contains(&v) || (v * 100.0).round() / 100.0 != v
                    })
                {
                    return Err(INVALID.into());
                }
            }
        }
        Ok(())
    }
}

fn connect(folder: &Path) -> Result<Connection> {
    fs::create_dir_all(folder).map_err(|_| STORAGE_ERROR)?;
    let mut db = Connection::open(folder.join(DATABASE)).map_err(db_error)?;
    db.busy_timeout(Duration::from_secs(4)).map_err(db_error)?;
    db.execute_batch("PRAGMA foreign_keys=ON; PRAGMA synchronous=FULL;")
        .map_err(db_error)?;
    let tx = db
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(db_error)?;
    let version: i64 = tx
        .query_row("PRAGMA user_version", [], |r| r.get(0))
        .map_err(db_error)?;
    match version {
        0 => tx
            .execute_batch(include_str!("schema.sql"))
            .map_err(db_error)?,
        1 => {}
        _ => return Err("This database requires a newer version of Hearth.".into()),
    }
    tx.commit().map_err(db_error)?;
    Ok(db)
}

pub fn load(folder: &Path) -> Result<Load> {
    let mut db = connect(folder)?;
    let tx = db.transaction().map_err(db_error)?;
    let (revision, active): (i64, i64) = tx
        .query_row(
            "SELECT revision, active FROM workspace WHERE id=1",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map_err(db_error)?;
    if revision == 0 {
        return Ok(Load {
            revision,
            document: None,
        });
    }
    let mut plans = Vec::new();
    let mut plan_stmt = tx
        .prepare("SELECT position,name,inputs FROM plans ORDER BY position")
        .map_err(db_error)?;
    let mut expense_stmt = tx
        .prepare("SELECT name,category,cents,enabled FROM expenses WHERE plan=?1 ORDER BY position")
        .map_err(db_error)?;
    let mut rows = plan_stmt.query([]).map_err(db_error)?;
    while let Some(row) = rows.next().map_err(db_error)? {
        let pos: i64 = row.get(0).map_err(db_error)?;
        if pos != plans.len() as i64 {
            return Err(INVALID.into());
        }
        let inputs: String = row.get(2).map_err(db_error)?;
        let expenses = expense_stmt
            .query_map([pos], |e| {
                Ok(Expense {
                    name: e.get(0)?,
                    group: e.get(1)?,
                    amount: e.get::<_, Option<i64>>(2)?.map(|n| n as f64 / 100.0),
                    enabled: e.get(3)?,
                })
            })
            .map_err(db_error)?
            .collect::<rusqlite::Result<Vec<_>>>()
            .map_err(db_error)?;
        plans.push(Plan {
            name: row.get(1).map_err(db_error)?,
            expenses,
            inputs: serde_json::from_str(&inputs).map_err(invalid)?,
        });
    }
    let budget = Budget {
        format: "hearth-il".into(),
        version: 1,
        active: active.try_into().map_err(invalid)?,
        plans,
    };
    budget.validate()?;
    Ok(Load {
        revision,
        document: Some(serde_json::to_string(&budget).map_err(invalid)?),
    })
}

pub fn save(folder: &Path, document: &str, expected: i64) -> Result<Save> {
    if document.len() > MAX_BYTES {
        return Err("Budget exceeds the 5 MB storage limit.".into());
    }
    let budget: Budget = serde_json::from_str(document).map_err(invalid)?;
    budget.validate()?;
    let mut db = connect(folder)?;
    let tx = db
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(db_error)?;
    // A stale second window must never replace a newer budget.
    let changed = tx
        .execute(
            "UPDATE workspace SET revision=revision+1,active=?1 WHERE id=1 AND revision=?2",
            params![budget.active as i64, expected],
        )
        .map_err(db_error)?;
    if changed != 1 {
        return Err(CONFLICT.into());
    }
    tx.execute("DELETE FROM plans", []).map_err(db_error)?;
    {
        let mut put_plan = tx
            .prepare("INSERT INTO plans(position,name,inputs) VALUES (?1,?2,?3)")
            .map_err(db_error)?;
        let mut put_expense=tx.prepare(
            "INSERT INTO expenses(plan,position,name,category,cents,enabled) VALUES (?1,?2,?3,?4,?5,?6)"
        ).map_err(db_error)?;
        for (i, plan) in budget.plans.iter().enumerate() {
            let inputs = serde_json::to_string(&plan.inputs).map_err(invalid)?;
            put_plan
                .execute(params![i as i64, plan.name, inputs])
                .map_err(db_error)?;
            for (j, e) in plan.expenses.iter().enumerate() {
                let cents = e.amount.map(|v| (v * 100.0).round() as i64);
                put_expense
                    .execute(params![
                        i as i64, j as i64, e.name, e.group, cents, e.enabled
                    ])
                    .map_err(db_error)?;
            }
        }
    }
    tx.commit().map_err(db_error)?;
    // An unavailable backup folder must not roll back a successful SQLite save.
    let backup_warning = backup(&db, folder, document, false).is_err();
    Ok(Save {
        revision: expected + 1,
        backup_warning,
    })
}

pub fn atomic_write(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let parent = path.parent().ok_or(io::ErrorKind::InvalidInput)?;
    let mut temp = tempfile::NamedTempFile::new_in(parent)?;
    temp.write_all(bytes)?;
    temp.as_file().sync_all()?;
    temp.persist(path)?;
    Ok(())
}

pub fn backups(folder: &Path) -> PathBuf {
    folder.join("Backups")
}

fn backup(db: &Connection, folder: &Path, document: &str, refresh: bool) -> Result<()> {
    let date: String = db
        .query_row("SELECT date('now','localtime')", [], |row| row.get(0))
        .map_err(db_error)?;
    let dir = backups(folder);
    let path = dir.join(format!("Hearth-auto-{date}.hearth.json"));
    if !refresh && path.is_file() {
        return Ok(());
    }
    fs::create_dir_all(&dir).map_err(|_| STORAGE_ERROR)?;
    atomic_write(&path, document.as_bytes()).map_err(|_| STORAGE_ERROR)?;
    rotate(&dir).map_err(|_| STORAGE_ERROR)?;
    Ok(())
}

// Retain the last seven days of automatic snapshots. Never rotate manual exports.
fn rotate(dir: &Path) -> io::Result<()> {
    let mut files = Vec::new();
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        if !entry.file_type()?.is_file() {
            continue;
        }
        let name = entry.file_name();
        let name = name.to_string_lossy();
        if let Some(date) = name
            .strip_prefix("Hearth-auto-")
            .and_then(|s| s.strip_suffix(".hearth.json"))
        {
            if date.len() == 10
                && date.bytes().enumerate().all(|(i, b)| {
                    if i == 4 || i == 7 {
                        b == b'-'
                    } else {
                        b.is_ascii_digit()
                    }
                })
            {
                files.push(entry.path());
            }
        }
    }
    files.sort();
    for path in files.iter().rev().skip(7) {
        fs::remove_file(path)?;
    }
    Ok(())
}

pub fn snapshot(folder: &Path) -> Result<()> {
    let current = load(folder)?;
    if let Some(doc) = current.document {
        let db = connect(folder)?;
        backup(&db, folder, &doc, true)?;
    }
    Ok(())
}

#[cfg(test)]
#[path = "store_tests.rs"]
mod tests;
