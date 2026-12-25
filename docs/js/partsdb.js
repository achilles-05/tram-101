// The parts database. It is SQLite compiled to WebAssembly, so the SQL shown on
// the page is the SQL that runs. "Two separate systems" really is two databases.

let engine;

function loadEngine() {
  engine ??= new Promise((done, fail) => {
    const script = document.createElement("script");
    script.src = "vendor/sql-wasm.js";
    script.onload = () => window.initSqlJs({ locateFile: (file) => `vendor/${file}` }).then(done, fail);
    script.onerror = () => fail(new Error("The database engine did not load."));
    document.head.append(script);
  });
  return engine;
}

const START = `
CREATE TABLE door (id TEXT PRIMARY KEY, status TEXT, tram INTEGER);
INSERT INTO door VALUES
  ('D-27', 'fitted', 98),
  ('D-28', 'fitted', 99),
  ('D-29', 'fitted', 100),
  ('D-30', 'on the shelf', 101);`;

const LEAVES = {
  return: { title: "Sent back", status: "sent back" },
  scrap: { title: "Scrapped", status: "scrapped" },
  repair: { title: "Sent to repair", status: "in repair" },
};

// What happens to the door, and where somebody types it in.
export function doorSteps(decision = "return") {
  const last = LEAVES[decision];
  return [
    { title: "On hold", where: "factory", sql: "UPDATE door SET status='on hold' WHERE id='D-30'" },
    { title: "Reordered", where: "office", sql: "INSERT INTO door VALUES ('D-31', 'on order', 101)" },
    { title: last.title, where: "factory", sql: `UPDATE door SET status='${last.status}' WHERE id='D-30'` },
  ];
}

export async function openSystems(shared) {
  const SQL = await loadEngine();
  const create = () => { const db = new SQL.Database(); db.run(START); return db; };
  const one = create();
  const systems = shared ? { shared: one } : { factory: one, office: create() };

  const count = (db, status) => db.exec("SELECT count(*) FROM door WHERE status = ?", [status])[0].values[0][0];
  return {
    names: Object.keys(systems),
    // With two systems a step only reaches the system it was typed into.
    record: (step) => (systems.shared ?? systems[step.where]).run(step.sql),
    counts: () => Object.values(systems).map((db) => ({ shelf: count(db, "on the shelf"), order: count(db, "on order") })),
    query: (name, sql) => systems[name].exec(sql),
    close: () => Object.values(systems).forEach((db) => db.close()),
  };
}
