use super::*;
use serde_json::json;

fn fixture() -> String {
    json!({
        "format":"hearth-il", "version":1, "active":1,
        "plans":[
            {"name":"Cash", "price":225000, "incomeMode":"net","expenses":[]},
            {"name":"Elgin & Oak", "price":null, "incomeMode":"salary", "county":"Kane",
            "rate":6.125,"down":18.14285714, "taxMode":"eav","localRate":7.25,
            "expenses":[
                {"group":"utilities","name":"Water / sewer","enabled":true,"amount":39.75},
                {"group":"living","name":"Café","enabled":false,"amount":0.0},
                {"group":"debt","name":"Education","enabled":true,"amount":null}
            ]}
        ]
    })
    .to_string()
}

#[test]
fn database_survives_reopen_and_preserves_amounts_and_order() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    assert!(load(root).unwrap().document.is_none());
    let original = fixture();
    let result = save(root, &original, 0).unwrap();
    assert_eq!(result.revision, 1);
    assert!(!result.backup_warning);
    let db = Connection::open(root.join(DATABASE)).unwrap();
    let amounts: Vec<Option<i64>> = db
        .prepare("SELECT cents FROM expenses ORDER BY position")
        .unwrap()
        .query_map([], |r| r.get(0))
        .unwrap()
        .collect::<rusqlite::Result<_>>()
        .unwrap();
    assert_eq!(amounts, vec![Some(3975), Some(0), None]);
    assert_eq!(
        db.query_row("PRAGMA integrity_check", [], |r| r.get::<_, String>(0))
            .unwrap(),
        "ok"
    );
    let reloaded = load(root).unwrap();
    assert_eq!(reloaded.revision, 1);
    assert_eq!(
        serde_json::from_str::<Value>(&original).unwrap(),
        serde_json::from_str::<Value>(&reloaded.document.unwrap()).unwrap()
    );
}

// This fictional two-plan export was made in the original browser release.
#[test]
fn browser_backup_survives_sqlite_and_local_recovery() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    let original = include_str!("../../tests/fixtures/browser-v1.json");
    let budget: Budget = serde_json::from_str(original).unwrap();
    let expected = serde_json::to_value(&budget).unwrap();
    assert_eq!(budget.plans.len(), 2);
    assert_eq!(budget.active, 1);
    save(root, original, 0).unwrap();
    let reopened = load(root).unwrap().document.unwrap();
    assert_eq!(serde_json::from_str::<Value>(&reopened).unwrap(), expected);
    snapshot(root).unwrap();
    let copy = fs::read_dir(backups(root))
        .unwrap()
        .next()
        .unwrap()
        .unwrap()
        .path();
    let recovery = fs::read_to_string(copy).unwrap();
    let other_dir = tempfile::tempdir().unwrap();
    save(other_dir.path(), &recovery, 0).unwrap();
    let restored = load(other_dir.path()).unwrap().document.unwrap();
    assert_eq!(serde_json::from_str::<Value>(&restored).unwrap(), expected);
}

#[test]
fn conflict_or_malformed_input_cannot_replace_saved_data() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    save(root, &fixture(), 0).unwrap();
    assert_eq!(
        save(root, &fixture().replace("Cash", "Stale"), 0).unwrap_err(),
        CONFLICT
    );
    for bad in [
        "{}".into(),
        "bad json".into(),
        fixture().replace("39.75", "-1.00"),
        fixture().replace("39.75", "0.002"),
        fixture().replace("hearth-il", "unknown"),
    ] {
        assert!(save(root, &bad, 1).is_err());
    }
    let saved = load(root).unwrap();
    assert_eq!(saved.revision, 1);
    assert!(saved.document.unwrap().contains("Cash"));
}

#[test]
fn sqlite_rolls_back_a_failure_after_removing_the_prior_rows() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    save(root, &fixture(), 0).unwrap();
    let db = connect(root).unwrap();
    db.execute_batch("CREATE TRIGGER fail_test BEFORE INSERT ON expenses BEGIN SELECT RAISE(ABORT, 'test failure'); END;").unwrap();
    assert!(save(root, &fixture().replace("Cash", "Changed"), 1).is_err());
    let unchanged = load(root).unwrap();
    assert_eq!(unchanged.revision, 1);
    assert!(unchanged.document.unwrap().contains("Cash"));
}

#[test]
fn unsupported_schema_is_preserved() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    let db = connect(root).unwrap();
    db.execute_batch("PRAGMA user_version=99").unwrap();
    assert!(load(root).is_err());
    assert!(save(root, &fixture(), 0).is_err());
    assert_eq!(
        db.query_row("PRAGMA user_version", [], |row| row.get::<_, i64>(0))
            .unwrap(),
        99
    );
}

#[test]
fn deleted_expenses_do_not_reappear_and_recovery_copy_can_be_imported() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    save(root, &fixture(), 0).unwrap();
    let mut next: Value = serde_json::from_str(&fixture()).unwrap();
    next["active"] = json!(0);
    next["plans"].as_array_mut().unwrap().pop();
    save(root, &next.to_string(), 1).unwrap();
    snapshot(root).unwrap();
    let file = fs::read_dir(backups(root))
        .unwrap()
        .next()
        .unwrap()
        .unwrap()
        .path();
    assert_eq!(
        serde_json::from_str::<Value>(&fs::read_to_string(file).unwrap()).unwrap(),
        next
    );
    let db = connect(root).unwrap();
    assert_eq!(
        db.query_row("SELECT COUNT(*) FROM expenses", [], |r| r.get::<_, i64>(0))
            .unwrap(),
        0
    );
}

#[test]
fn only_automatic_copies_are_rotated() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    for day in 1..=10 {
        let name = format!("Hearth-auto-2026-10-{day:02}.hearth.json");
        fs::write(root.join(name), fixture()).unwrap();
    }
    fs::write(root.join("My own copy.hearth.json"), "manual").unwrap();
    rotate(root).unwrap();
    assert_eq!(fs::read_dir(root).unwrap().count(), 8);
    assert!(root.join("Hearth-auto-2026-10-04.hearth.json").exists());
    assert!(!root.join("Hearth-auto-2026-10-03.hearth.json").exists());
    assert!(root.join("My own copy.hearth.json").exists());
}

#[test]
fn recovery_copy_failure_is_separate_from_database_failure() {
    let dir = tempfile::tempdir().unwrap();
    fs::write(backups(dir.path()), "file blocking the folder").unwrap();
    let response = save(dir.path(), &fixture(), 0).unwrap();
    assert!(response.backup_warning);
    assert_eq!(load(dir.path()).unwrap().revision, 1);
}
