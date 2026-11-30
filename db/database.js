const { createClient } = require('@libsql/client');
const bcrypt = require('bcryptjs');

let _db = null;

function wrap(client) {
  const prepare = (sql) => ({
    async get(...args) {
      const r = await client.execute({ sql, args: args.flat().map(a => a ?? null) });
      return r.rows[0] ?? undefined;
    },
    async all(...args) {
      const r = await client.execute({ sql, args: args.flat().map(a => a ?? null) });
      return r.rows;
    },
    async run(...args) {
      const r = await client.execute({ sql, args: args.flat().map(a => a ?? null) });
      return { lastInsertRowid: r.lastInsertRowid ? Number(r.lastInsertRowid) : null };
    }
  });
  return {
    prepare,
    async batch(stmts) {
      return client.batch(stmts.map(s => ({ sql: s.sql, args: (s.args || []).map(a => a ?? null) })));
    },
    async exec(sql) {
      const stmts = sql.split(';').map(s => s.trim()).filter(Boolean);
      for (const s of stmts) await client.execute({ sql: s, args: [] });
    }
  };
}

async function init() {
  const client = createClient({
    url: process.env.TURSO_URL,
    authToken: process.env.TURSO_TOKEN,
  });

  const tables = [
    `CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL,
      name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'employee',
      department TEXT,
      position TEXT,
      phone TEXT,
      email TEXT,
      hire_date TEXT,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,
    `CREATE TABLE IF NOT EXISTS attendance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      date TEXT NOT NULL,
      check_in TEXT,
      check_out TEXT,
      type TEXT NOT NULL DEFAULT 'normal',
      note TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,
    `CREATE TABLE IF NOT EXISTS leaves (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      type TEXT NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      days REAL NOT NULL,
      reason TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      approved_by INTEGER,
      approved_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,
    `CREATE TABLE IF NOT EXISTS salaries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      year INTEGER NOT NULL,
      month INTEGER NOT NULL,
      base_salary INTEGER NOT NULL DEFAULT 0,
      overtime_pay INTEGER NOT NULL DEFAULT 0,
      bonus INTEGER NOT NULL DEFAULT 0,
      deduction INTEGER NOT NULL DEFAULT 0,
      net_pay INTEGER NOT NULL DEFAULT 0,
      note TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,
    `CREATE TABLE IF NOT EXISTS finance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL,
      category TEXT NOT NULL,
      amount INTEGER NOT NULL,
      description TEXT,
      date TEXT NOT NULL,
      receipt_no TEXT,
      created_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,
    `CREATE TABLE IF NOT EXISTS inventory (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      quantity REAL NOT NULL DEFAULT 0,
      unit TEXT NOT NULL DEFAULT '개',
      min_quantity REAL DEFAULT 0,
      location TEXT,
      note TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,
    `CREATE TABLE IF NOT EXISTS inventory_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      inventory_id INTEGER NOT NULL,
      type TEXT NOT NULL,
      quantity REAL NOT NULL,
      reason TEXT,
      created_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,
    `CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS attendance_change_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      attendance_id INTEGER,
      user_id INTEGER NOT NULL,
      date TEXT NOT NULL,
      requested_check_in TEXT,
      requested_check_out TEXT,
      requested_type TEXT,
      reason TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      reviewed_by INTEGER,
      reviewed_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`
  ];

  // 새 테이블들
  tables.push(`CREATE TABLE IF NOT EXISTS timesheet_manual_hours (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    year INTEGER NOT NULL,
    month INTEGER NOT NULL,
    day INTEGER NOT NULL,
    hours REAL NOT NULL,
    UNIQUE(user_id, year, month, day)
  )`);
  tables.push(`CREATE TABLE IF NOT EXISTS timesheet_adjustments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    year INTEGER NOT NULL,
    month INTEGER NOT NULL,
    adj REAL DEFAULT 0,
    adj1 REAL DEFAULT 0,
    UNIQUE(user_id, year, month)
  )`);
  tables.push(`CREATE TABLE IF NOT EXISTS timesheet_notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    year INTEGER NOT NULL,
    month INTEGER NOT NULL,
    content TEXT,
    UNIQUE(year, month)
  )`);

  tables.push(`CREATE TABLE IF NOT EXISTS timesheet_confirmations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    year INTEGER NOT NULL,
    month INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    comment TEXT,
    confirmed_at TEXT,
    admin_comment TEXT,
    admin_replied_at TEXT,
    UNIQUE(user_id, year, month)
  )`);

  tables.push(`CREATE TABLE IF NOT EXISTS timesheet_confirmation_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    year INTEGER NOT NULL,
    month INTEGER NOT NULL,
    actor TEXT NOT NULL,
    action TEXT NOT NULL,
    comment TEXT,
    created_at TEXT NOT NULL
  )`);

  tables.push(`CREATE TABLE IF NOT EXISTS shareholder_participation (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    year INTEGER NOT NULL,
    month INTEGER NOT NULL,
    day INTEGER NOT NULL,
    participated INTEGER NOT NULL DEFAULT 0,
    UNIQUE(user_id, year, month, day)
  )`);
  tables.push(`CREATE TABLE IF NOT EXISTS sh_notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    year INTEGER NOT NULL,
    month INTEGER NOT NULL,
    content TEXT,
    UNIQUE(year, month)
  )`);
  tables.push(`CREATE TABLE IF NOT EXISTS google_tokens (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL UNIQUE,
    access_token TEXT,
    refresh_token TEXT NOT NULL,
    expiry_date INTEGER,
    calendar_id TEXT DEFAULT 'primary',
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`);
  tables.push(`CREATE TABLE IF NOT EXISTS shareholder_extra (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    year INTEGER NOT NULL,
    month INTEGER NOT NULL,
    day INTEGER NOT NULL,
    participated INTEGER NOT NULL DEFAULT 0,
    UNIQUE(user_id, year, month, day)
  )`);
  tables.push(`CREATE TABLE IF NOT EXISTS gcal_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source TEXT NOT NULL,
    source_id INTEGER,
    gcal_event_id TEXT NOT NULL,
    user_id INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`);
  tables.push(`CREATE TABLE IF NOT EXISTS sales_revenue (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    year INTEGER NOT NULL,
    month INTEGER NOT NULL,
    working_days REAL DEFAULT 0,
    baemin INTEGER DEFAULT 0,
    other_sales INTEGER DEFAULT 0,
    other_income INTEGER DEFAULT 0,
    note TEXT,
    UNIQUE(year, month)
  )`);
  tables.push(`CREATE TABLE IF NOT EXISTS sales_yts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    year INTEGER NOT NULL,
    month INTEGER NOT NULL,
    baemin_input INTEGER DEFAULT 0,
    other_input INTEGER DEFAULT 0,
    external_input INTEGER DEFAULT 0,
    baemin_request INTEGER DEFAULT 0,
    other_request INTEGER DEFAULT 0,
    external_request INTEGER DEFAULT 0,
    baemin_next INTEGER DEFAULT 0,
    other_next INTEGER DEFAULT 0,
    external_next INTEGER DEFAULT 0,
    UNIQUE(year, month)
  )`);

  tables.push(`CREATE TABLE IF NOT EXISTS user_permissions (
    user_id INTEGER NOT NULL,
    page TEXT NOT NULL,
    can_view INTEGER DEFAULT 0,
    can_edit INTEGER DEFAULT 0,
    PRIMARY KEY(user_id, page)
  )`);

  tables.push(`CREATE TABLE IF NOT EXISTS checklist_data (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date TEXT NOT NULL,
    timeslot TEXT NOT NULL,
    data TEXT NOT NULL,
    updated_at TEXT DEFAULT (datetime('now')),
    UNIQUE(date, timeslot)
  )`);

  tables.push(`CREATE TABLE IF NOT EXISTS checklist_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    user_id INTEGER NOT NULL,
    username TEXT NOT NULL,
    date TEXT NOT NULL,
    timeslot TEXT NOT NULL,
    tent_no TEXT,
    field TEXT,
    old_value TEXT,
    new_value TEXT,
    action TEXT NOT NULL
  )`);

  tables.push(`CREATE TABLE IF NOT EXISTS fcm_tokens (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    token TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    UNIQUE(user_id, token)
  )`);

  tables.push(`CREATE TABLE IF NOT EXISTS user_settings (
    user_id INTEGER NOT NULL,
    key TEXT NOT NULL,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    PRIMARY KEY(user_id, key)
  )`);

  tables.push(`CREATE TABLE IF NOT EXISTS sessions (
    sid TEXT PRIMARY KEY,
    data TEXT NOT NULL,
    expires INTEGER NOT NULL
  )`);

  tables.push(`CREATE TABLE IF NOT EXISTS community_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    user_name TEXT NOT NULL,
    channel TEXT NOT NULL DEFAULT 'free',
    content TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  )`);

  tables.push(`CREATE TABLE IF NOT EXISTS corp_credentials (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    category TEXT NOT NULL DEFAULT '기타',
    site_name TEXT NOT NULL,
    url TEXT,
    login_id TEXT,
    password TEXT,
    memo TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  )`);

  tables.push(`CREATE TABLE IF NOT EXISTS call_rooms (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    created_by_id INTEGER NOT NULL,
    created_by_name TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  )`);

  tables.push(`CREATE TABLE IF NOT EXISTS call_room_members (
    room_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    PRIMARY KEY (room_id, user_id)
  )`);

  tables.push(`CREATE TABLE IF NOT EXISTS payhere_products (
    sku TEXT PRIMARY KEY,
    product_name TEXT NOT NULL,
    category TEXT,
    barcode TEXT,
    price INTEGER DEFAULT 0,
    stock_qty REAL DEFAULT 0,
    threshold INTEGER,
    updated_at TEXT
  )`);

  tables.push(`CREATE TABLE IF NOT EXISTS push_subscriptions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    endpoint TEXT NOT NULL,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    UNIQUE(user_id, endpoint)
  )`);

  tables.push(`CREATE TABLE IF NOT EXISTS board_posts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    author_name TEXT NOT NULL,
    title TEXT NOT NULL,
    content TEXT,
    is_notice INTEGER DEFAULT 0,
    notice_until TEXT,
    views INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now','localtime')),
    updated_at TEXT DEFAULT (datetime('now','localtime'))
  )`);

  tables.push(`CREATE TABLE IF NOT EXISTS contact_groups (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    category TEXT,
    memo TEXT,
    created_at TEXT DEFAULT (datetime('now','localtime'))
  )`);

  tables.push(`CREATE TABLE IF NOT EXISTS contacts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    group_id INTEGER NOT NULL REFERENCES contact_groups(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    email TEXT,
    phone TEXT,
    address TEXT,
    memo TEXT,
    custom_values TEXT DEFAULT '{}',
    created_at TEXT DEFAULT (datetime('now','localtime')),
    updated_at TEXT DEFAULT (datetime('now','localtime'))
  )`);

  // ── 회의록 ────────────────────────────────────────────────────────────
  tables.push(`CREATE TABLE IF NOT EXISTS meetings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    meeting_type TEXT NOT NULL DEFAULT 'staff',
    scheduled_at TEXT,
    status TEXT NOT NULL DEFAULT 'preparing',
    attendee_ids TEXT DEFAULT '[]',
    recorder_id INTEGER,
    view_scope TEXT DEFAULT '[]',
    notes TEXT DEFAULT '',
    created_by INTEGER NOT NULL,
    created_at TEXT DEFAULT (datetime('now','localtime')),
    updated_at TEXT DEFAULT (datetime('now','localtime'))
  )`);

  tables.push(`CREATE TABLE IF NOT EXISTS meeting_agendas (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    meeting_id INTEGER NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'discussing',
    memo TEXT DEFAULT '',
    created_at TEXT DEFAULT (datetime('now','localtime')),
    updated_at TEXT DEFAULT (datetime('now','localtime'))
  )`);

  tables.push(`CREATE TABLE IF NOT EXISTS meeting_tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    meeting_id INTEGER,
    agenda_id INTEGER,
    title TEXT NOT NULL,
    description TEXT DEFAULT '',
    assignee_id INTEGER,
    due_date TEXT,
    due_unset INTEGER DEFAULT 0,
    completion_criteria TEXT DEFAULT '',
    priority TEXT DEFAULT 'normal',
    status TEXT DEFAULT 'pending',
    view_scope TEXT DEFAULT 'staff_public',
    public_description TEXT DEFAULT '',
    confirmed_at TEXT,
    confirmed_by INTEGER,
    confirmed_snapshot TEXT DEFAULT '{}',
    assignee_acknowledged_at TEXT,
    created_by INTEGER NOT NULL,
    created_at TEXT DEFAULT (datetime('now','localtime')),
    updated_at TEXT DEFAULT (datetime('now','localtime'))
  )`);

  tables.push(`CREATE TABLE IF NOT EXISTS meeting_task_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id INTEGER NOT NULL,
    changed_by INTEGER NOT NULL,
    changed_at TEXT DEFAULT (datetime('now','localtime')),
    field_name TEXT NOT NULL,
    old_value TEXT,
    new_value TEXT
  )`);

  tables.push(`CREATE TABLE IF NOT EXISTS contact_fields (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    group_id INTEGER NOT NULL REFERENCES contact_groups(id) ON DELETE CASCADE,
    label TEXT NOT NULL,
    field_type TEXT NOT NULL DEFAULT 'text',
    sort_order INTEGER NOT NULL DEFAULT 0
  )`);

  tables.push(`CREATE TABLE IF NOT EXISTS dashboard_schedule (
    date TEXT NOT NULL,
    slot INTEGER NOT NULL DEFAULT 0,
    text TEXT NOT NULL DEFAULT '',
    color TEXT,
    updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    updated_by TEXT,
    PRIMARY KEY (date, slot)
  )`);

  tables.push(`CREATE TABLE IF NOT EXISTS subscriptions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_name TEXT NOT NULL,
    phone TEXT NOT NULL,
    plan TEXT NOT NULL,
    start_date TEXT NOT NULL,
    billing_day INTEGER NOT NULL DEFAULT 1,
    mandatory_months INTEGER NOT NULL,
    mandatory_end_date TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    billing_key TEXT,
    last_billed_at TEXT,
    next_bill_at TEXT,
    memo TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    created_by TEXT
  )`);

  tables.push(`CREATE TABLE IF NOT EXISTS subscription_payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    subscription_id INTEGER NOT NULL,
    amount INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    billed_at TEXT,
    toss_order_id TEXT,
    toss_payment_key TEXT,
    fail_reason TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  )`);

  tables.push(`CREATE TABLE IF NOT EXISTS task_templates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    category TEXT,
    phase TEXT,
    departments TEXT,
    frequency TEXT NOT NULL,
    day_of_week TEXT,
    day_of_month INTEGER,
    active INTEGER NOT NULL DEFAULT 1,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  )`);

  tables.push(`CREATE TABLE IF NOT EXISTS task_completions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id INTEGER NOT NULL,
    period_key TEXT NOT NULL,
    completed_by TEXT,
    completed_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    UNIQUE(task_id, period_key)
  )`);

  for (const sql of tables) {
    await client.execute({ sql, args: [] });
  }

  // users 테이블에 새 컬럼 추가 (이미 있으면 무시)
  const newCols = [
    "ALTER TABLE users ADD COLUMN employee_type TEXT DEFAULT '평일'",
    "ALTER TABLE users ADD COLUMN ssn TEXT",
    "ALTER TABLE users ADD COLUMN bank_name TEXT",
    "ALTER TABLE users ADD COLUMN bank_account TEXT",
    "ALTER TABLE users ADD COLUMN hourly_rate INTEGER DEFAULT 0",
    "ALTER TABLE users ADD COLUMN birth_date TEXT",
    "ALTER TABLE users ADD COLUMN call_enabled INTEGER DEFAULT 0",
    "ALTER TABLE community_messages ADD COLUMN room_id INTEGER",
    "ALTER TABLE timesheet_confirmations ADD COLUMN admin_comment TEXT",
    "ALTER TABLE timesheet_confirmations ADD COLUMN admin_replied_at TEXT",
    "ALTER TABLE attendance ADD COLUMN work_location INTEGER DEFAULT 1",
    `CREATE TABLE IF NOT EXISTS timesheet_confirmation_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      year INTEGER NOT NULL,
      month INTEGER NOT NULL,
      actor TEXT NOT NULL,
      action TEXT NOT NULL,
      comment TEXT,
      created_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS hourly_rate_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      hourly_rate INTEGER NOT NULL,
      effective_from TEXT NOT NULL,
      note TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    )`,
    "ALTER TABLE task_templates ADD COLUMN phase TEXT",
    "ALTER TABLE task_templates ADD COLUMN departments TEXT",
    "ALTER TABLE contacts ADD COLUMN custom_values TEXT DEFAULT '{}'",
    "ALTER TABLE meetings ADD COLUMN notes TEXT DEFAULT ''",
    "ALTER TABLE meetings ADD COLUMN transcript TEXT DEFAULT '[]'",
    `CREATE TABLE IF NOT EXISTS meeting_transcript_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      meeting_id INTEGER NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL,
      speaker_name TEXT NOT NULL,
      text TEXT NOT NULL,
      recorded_at TEXT NOT NULL
    )`,
  ];
  for (const sql of newCols) {
    try { await client.execute({ sql, args: [] }); } catch {}
  }

  const r = await client.execute({ sql: 'SELECT id FROM users WHERE username = ?', args: ['admin'] });
  if (!r.rows[0]) {
    const hash = bcrypt.hashSync('admin1234', 10);
    await client.execute({
      sql: 'INSERT INTO users (username, password, name, role, department, position) VALUES (?, ?, ?, ?, ?, ?)',
      args: ['admin', hash, '관리자', 'superadmin', '경영', '대표']
    });
    console.log('관리자 계정 생성: admin / admin1234');
  }

  // 권한 마이그레이션: 구 role(admin/employee/주말) → user + user_permissions
  const DEFAULT_PERMS = {
    admin: {
      dashboard: {view:1,edit:1}, employees: {view:1,edit:1},
      attendance: {view:1,edit:1}, salary: {view:1,edit:1},
    },
    employee: {
      dashboard: {view:1,edit:0}, employees: {view:1,edit:0},
      attendance: {view:1,edit:1}, salary: {view:1,edit:0},
    },
    '주말': {
      attendance: {view:1,edit:1},
    },
  };
  const oldRoleUsers = await client.execute({ sql: "SELECT id, role FROM users WHERE role IN ('admin','employee','주말')", args: [] });
  for (const u of oldRoleUsers.rows) {
    const perms = DEFAULT_PERMS[u.role] || {};
    for (const [page, perm] of Object.entries(perms)) {
      await client.execute({
        sql: 'INSERT OR IGNORE INTO user_permissions (user_id,page,can_view,can_edit) VALUES (?,?,?,?)',
        args: [u.id, page, perm.view, perm.edit]
      });
    }
    await client.execute({ sql: "UPDATE users SET role='user' WHERE id=?", args: [u.id] });
  }

  // 유입 데이터 초기 시드 (이미 있으면 skip)
  const existingYts = await client.execute({ sql: 'SELECT COUNT(*) as cnt FROM sales_yts', args: [] });
  if (!existingYts.rows[0]?.cnt) {
    // [year, month, naver_input, other_input, ext_input, naver_req, other_req, ext_req, naver_next, other_next, ext_next]
    const ytsSeed = [
      // 2022년 (5월부터 시작)
      [2022,5,18281,452,10,3751,127,0,1204,95,0],
      [2022,6,10537,168,9,1463,26,2,1473,38,1],
      [2022,7,7680,107,4,800,13,0,522,8,0],
      [2022,8,6502,80,9,685,8,1,592,9,1],
      [2022,9,6002,79,24,671,6,0,390,3,0],
      [2022,10,6987,160,26,667,15,0,592,16,0],
      [2022,11,13068,235,81,390,12,1,246,7,0],
      [2022,12,2070,47,17,60,1,0,45,1,0],
      // 2023년
      [2023,1,2421,23,3,79,1,0,44,1,0],
      [2023,2,3449,38,0,114,0,0,95,0,0],
      [2023,3,6350,72,1,321,8,0,184,3,0],
      [2023,4,15097,156,0,768,8,0,326,6,0],
      [2023,5,26616,239,2,1383,29,0,749,12,0],
      [2023,6,21972,276,1,1063,11,0,840,11,0],
      [2023,7,13360,120,1,516,10,0,330,2,0],
      [2023,8,13081,113,11,818,12,0,624,4,0],
      [2023,9,14749,104,3,820,10,0,464,9,0],
      [2023,10,15630,175,4,1001,25,0,810,20,0],
      [2023,11,7117,73,4,433,9,0,355,8,0],
      [2023,12,5056,30,0,326,5,0,301,5,0],
      // 2024년
      [2024,1,4573,19,0,223,3,0,172,2,0],
      [2024,2,6254,41,1,337,4,0,234,4,0],
      [2024,3,9165,88,7,540,11,0,368,3,0],
      [2024,4,16523,141,77,1199,20,2,608,7,1],
      [2024,5,18492,220,136,1140,32,4,822,25,2],
      [2024,6,16320,149,137,784,13,0,714,13,0],
      [2024,7,18429,121,73,538,10,1,307,6,1],
      [2024,8,16251,81,75,549,4,2,438,4,0],
      [2024,9,18529,200,124,1038,31,8,670,14,3],
      [2024,10,20435,156,187,1093,25,10,844,17,6],
      [2024,11,11690,127,123,590,12,3,598,14,4],
      [2024,12,8574,65,49,352,4,3,316,3,3],
      // 2025년
      [2025,1,7385,50,69,272,9,1,240,7,2],
      [2025,2,6382,48,46,223,5,0,159,2,0],
      [2025,3,10094,73,91,376,7,1,287,7,1],
      [2025,4,17911,115,75,841,14,2,349,3,2],
      [2025,5,17892,117,33,796,26,0,785,23,0],
      [2025,6,16137,116,27,632,16,1,588,17,0],
      [2025,7,16630,64,21,701,4,0,485,4,0],
      [2025,8,15261,46,12,558,16,0,499,9,0],
      [2025,9,14524,23,13,619,6,1,322,3,1],
      [2025,10,17433,35,13,942,7,1,749,10,0],
      [2025,11,10580,15,10,543,5,0,527,4,1],
      [2025,12,8215,25,2,411,10,0,375,7,0],
      // 2026년 (1~6월)
      [2026,1,3308,12,3,75,0,0,52,0,0],
      [2026,2,5466,7,6,333,1,0,263,1,0],
      [2026,3,8067,19,5,381,6,0,286,2,0],
      [2026,4,15320,24,16,943,3,1,471,5,1],
      [2026,5,19119,68,12,869,9,1,870,4,1],
      [2026,6,13355,50,6,720,4,0,561,5,0],
    ];
    for (const [y,m,bi,oi,ei,br,or_,er,bn,on_,en] of ytsSeed) {
      try {
        await client.execute({
          sql: 'INSERT OR IGNORE INTO sales_yts (year,month,baemin_input,other_input,external_input,baemin_request,other_request,external_request,baemin_next,other_next,external_next) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
          args: [y,m,bi,oi,ei,br,or_,er,bn,on_,en]
        });
      } catch {}
    }
    console.log('유입 초기 데이터 삽입 완료');
  }

  // 매출 데이터 초기 시드 (이미 있으면 skip)
  const existingSales = await client.execute({ sql: 'SELECT COUNT(*) as cnt FROM sales_revenue', args: [] });
  if (!existingSales.rows[0]?.cnt) {
    const salesSeed = [
      // 2023년 (배민 = 전체 매출, 세분화 없음)
      [2023,1,11,5500000,0,0],[2023,2,8,14705500,0,0],[2023,3,9,28322700,0,0],
      [2023,4,10,46472400,0,0],[2023,5,10.5,100758000,0,0],[2023,6,9.5,118087500,0,0],
      [2023,7,10,53516500,0,0],[2023,8,9.5,81734700,0,0],[2023,9,11,72946500,0,0],
      [2023,10,12,119215800,0,0],[2023,11,8,53222500,0,0],[2023,12,9,43000000,0,0],
      // 2024년
      [2024,1,9,17187000,3892500,0],[2024,2,10,24000000,7159000,0],
      [2024,3,11,40259000,14960000,0],[2024,4,9,69948000,27993900,0],
      [2024,5,10.5,97861500,33315500,0],[2024,6,11.5,85867500,31179450,0],
      [2024,7,8,34817000,12766300,0],[2024,8,10.5,51302600,12020450,0],
      [2024,9,12,73819100,23016740,0],[2024,10,11.5,109577800,32513438,5646000],
      [2024,11,9,75885500,25768700,674000],[2024,12,10,36552000,8438000,0],
      // 2025년
      [2025,1,13,26269700,5010500,0],[2025,2,8,17145000,2844200,1000000],
      [2025,3,11,34687500,10995500,0],[2025,4,8,44850600,17964200,1350000],
      [2025,5,11.5,112593000,32492608,0],[2025,6,11,83518100,25759850,0],
      [2025,7,8,63635700,15819153,0],[2025,8,11,71286900,19683003,0],
      [2025,9,8,41199700,15470455,0],[2025,10,13,100067700,24985778,0],
      [2025,11,10,70413900,20259358,0],[2025,12,9,47863400,10887275,0],
      // 2026년 (1~6월까지만)
      [2026,1,10,6666300,1364000,0],[2026,2,11,29718100,6201300,0],
      [2026,3,10,36096800,11070054,0],[2026,4,8,60335100,20358850,0],
      [2026,5,13,119620700,39115890,0],[2026,6,9,84841000,21910750,0],
    ];
    for (const [year,month,wd,baemin,other,income] of salesSeed) {
      try {
        await client.execute({
          sql: 'INSERT OR IGNORE INTO sales_revenue (year,month,working_days,baemin,other_sales,other_income) VALUES (?,?,?,?,?,?)',
          args: [year, month, wd, baemin, other, income]
        });
      } catch {}
    }
    console.log('매출 초기 데이터 삽입 완료');
  }

  // 7월 17일 인원체크리스트 초기 데이터 시드
  // 15시 tent4[2]가 박현민이 아니면 (동명이인 같은자리 미반영) 재시드
  const existingCL17_15 = await client.execute({ sql: "SELECT data FROM checklist_data WHERE date='2026-07-17' AND timeslot='15'", args: [] });
  if (existingCL17_15.rows[0]) {
    try {
      const d15 = JSON.parse(existingCL17_15.rows[0].data);
      // 박현민은 11시 2번 → 15시도 2번이어야 함. 다르면 재시드
      if (d15.tent4?.[2]?.name !== '박현민') {
        await client.execute({ sql: "DELETE FROM checklist_data WHERE date='2026-07-17'", args: [] });
      }
    } catch { await client.execute({ sql: "DELETE FROM checklist_data WHERE date='2026-07-17'", args: [] }); }
  }
  const existingCL17 = await client.execute({ sql: "SELECT COUNT(*) as cnt FROM checklist_data WHERE date='2026-07-17'", args: [] });
  if (!existingCL17.rows[0]?.cnt) {
    // 텐트 배정: 예약인원 많을수록 낮은 번호(A에 가까운) 텐트에 배정
    // 불멍세트: 오희경(15시), 신선미(15시), 노연수(19시) 3명만
    // two_time — 11 15: 강다원,김해리,박영재,박현민,송유나,이선규,조정인,함승희 / 15 19: 고승찬,신선미,오희경,이홍구,하인혜
    const R = (no, prod, name, reserved, child_pool, adult_pool, bulmung, play, two_time) => ({
      tent_no: String(no), product: prod||'', visit_count:'', name: name||'', reserved: reserved||'',
      actual:'', two_time: two_time||'', play: play||'', child_pool: child_pool||'', adult_pool: adult_pool||'',
      bulmung: bulmung||'', adult_only:'', extra_hour:'', memo:''
    });
    const E = (no) => R(no,'','','','','','','');

    const cl17_11 = {
      summary:{}, extra:[
        R('','','권일남',4,'2','2','',''), R('','','권일남',1,'1','','',''), R('','','방승완',5,'3','','',''),
      ],
      // M텐트(0-5: tent4, 6-11: tent2): S+M 12명, 예약인원 내림차순
      tent4:[
        R(0,'M','이유나',6,'2','2','',''),
        R(1,'M','지정은',5,'1','2','',''),
        R(2,'M','박현민',5,'2','3','','','11 15'),
        R(3,'M','전은선',5,'','','',''),
        R(4,'S','서원진',5,'1','1','',''),
        R(5,'M','송영석',5,'','','',''),
      ],
      tent2:[
        R(6,'S','김숙현',5,'2','3','','2'),
        R(7,'M','김유덕',5,'','','',''),
        R(8,'M','정이진',4,'2','','',''),
        R(9,'M','송유나',4,'2','','','2','11 15'),
        R(10,'S','이은주',4,'1','2','',''),
        R(11,'S','박성호',3,'1','1','',''),
      ],
      // L텐트(A-S): L제품 13명, 예약인원 내림차순
      tent8:[
        R('A','L','이선규',12,'4','2','','','11 15'),
        R('B','L','조정인',11,'4','7','','','11 15'),
        R('C','L','박영재',11,'','4','','','11 15'),
        R('D','L','김해리',10,'4','3','','','11 15'),
        R('E','L','한보라',10,'4','3','',''),
        R('F','L','신현주',9,'','','',''),
        R('G','L','최우철',9,'2','3','',''),
        R('H','L','박선주',9,'3','2','',''),
        R('J','L','함승희',9,'4','2','','','11 15'),
        R('K','L','강다원',8,'4','2','','','11 15'),
        R('L','L','정진희',7,'2','4','',''),
        R('P','L','안다영',7,'2','4','',''),
        R('S','L','송민경',7,'4','','',''),
      ],
    };

    const cl17_15 = {
      summary:{}, extra:[ R('','','오유미',2,'','2','','') ],
      // M텐트: 박현민→2번(11시와 동일), 송유나→9번(11시와 동일), 나머지 예약인원 내림차순
      tent4:[
        R(0,'M','이의재',6,'2','2','',''),
        R(1,'S','김미란',6,'3','','',''),
        R(2,'M','박현민',5,'','','','','11 15'),  // 11시 2번 유지
        R(3,'M','하인혜',6,'2','2','','','15 19'),
        R(4,'M','박규리',5,'1','3','',''),
        R(5,'M','고승찬',4,'','','','','15 19'),
      ],
      tent2:[
        R(6,'M','이태훈',4,'2','2','',''),
        R(7,'M','김복준',4,'','4','',''),
        R(8,'M','신선미',4,'1','1','o','','15 19'),
        R(9,'M','송유나',4,'','','','','11 15'),  // 11시 9번 유지
        R(10,'S','주소연',3,'','','',''),
        R(11,'S','김옥희',3,'','2','',''),
      ],
      // L텐트: 이선규→A, 조정인→B, 박영재→C, 김해리→D, 함승희→J, 강다원→K (11시 동일)
      tent8:[
        R('A','L','이선규',12,'','','','','11 15'),  // 11시 A 유지
        R('B','L','조정인',11,'','','','','11 15'),  // 11시 B 유지
        R('C','L','박영재',7,'6','','','','11 15'),  // 11시 C 유지
        R('D','L','김해리',16,'1','3','','','11 15'), // 11시 D 유지
        R('E','L','김유미',12,'','','',''),
        R('F','L','임일해',11,'4','4','',''),
        R('G','L','오희경',9,'3','','o','','15 19'),
        R('H','L','강지연',7,'','','',''),
        R('J','L','함승희',9,'','','','','11 15'),  // 11시 J 유지
        R('K','L','강다원',8,'','','','','11 15'),  // 11시 K 유지
        R('L','L','이홍구',7,'','','','','15 19'),
        R('P','L','최예솔',7,'','','',''),
        R('S','L','고창민',7,'','','',''),
      ],
    };

    const cl17_19 = {
      summary:{}, extra:[],
      // M텐트: 신선미→8번(15시와 동일), 나머지 예약인원 내림차순
      tent4:[
        R(0,'M','백남주',4,'','','',''),
        R(1,'M','손광훈',4,'','','',''),
        R(2,'M','강고은',4,'','','',''),
        R(3,'S','노연수',4,'','2','o',''),
        R(4,'M','양준황',4,'','','',''),
        R(5,'S','이정환',3,'','','',''),
      ],
      tent2:[
        R(6,'S','배성흥',2,'','','',''),
        R(7,'S','조재현',2,'','','',''),
        R(8,'M','신선미',4,'','','','','15 19'),  // 15시 8번 유지
        R(9,'S','김덕환',2,'','','',''),
        R(10,'S','김가영',2,'','','',''),
        R(11,'S','구태성',2,'','2','',''),
      ],
      // L텐트: 오희경→G(15시와 동일), 이홍구→L(15시와 동일), 나머지 예약인원 내림차순
      tent8:[
        R('A','L','박건표',9,'','','',''),
        R('B','M','하인혜',6,'','','','','15 19'),
        R('C','M','김지영',6,'','','',''),
        R('D','M','고승찬',4,'','','','','15 19'),
        R('E','M','이지운',4,'','','',''),
        R('F','M','주영우',4,'','','',''),
        R('G','L','오희경',9,'','','','','15 19'),  // 15시 G 유지
        R('H','M','조우민',4,'','','',''),
        E('J'), E('K'),
        R('L','L','이홍구',7,'','','','','15 19'),  // 15시 L 유지
        E('P'), E('S'),
      ],
    };

    for (const [ts, d] of [['11',cl17_11],['15',cl17_15],['19',cl17_19]]) {
      try {
        await client.execute({
          sql: "INSERT OR REPLACE INTO checklist_data (date, timeslot, data) VALUES ('2026-07-17', ?, ?)",
          args: [ts, JSON.stringify(d)]
        });
      } catch {}
    }
    console.log('7월 17일 인원체크리스트 초기 데이터 삽입 완료');
  }

  // 7월 18일 인원체크리스트 초기 데이터 시드
  const existingCL = await client.execute({ sql: "SELECT COUNT(*) as cnt FROM checklist_data WHERE date='2026-07-18'", args: [] });
  if (!existingCL.rows[0]?.cnt) {
    const T4 = (no, prod, name, reserved, two_time, child_pool, adult_pool, bulmung, adult_only) => ({
      tent_no: String(no), product: prod || '', visit_count: '', name: name || '', reserved: reserved || '',
      actual: '', two_time: two_time || '', play: '', child_pool: child_pool || '', adult_pool: adult_pool || '',
      bulmung: bulmung || '', adult_only: adult_only || '', memo: ''
    });
    const EMPTY = (no) => T4(no, '', '', '', '', '', '', '', '');
    const T8_ROWS = ['A','B','C','D','E','F','G','H','J','K','L','P','S','티켓'];
    const emptyT8 = T8_ROWS.map(no => EMPTY(no));

    const slot11 = {
      summary: { bulmung_count:'', play_count:'', child_pool:'', adult_pool:'', total_pool:'', tent4:'', tent2:'', tent8:'', group20:'', group30:'', total:'' },
      tent4: [
        T4(0,'m','권민희',6,'11 15',2,4,'',''),
        T4(1,'m','고정임',4,'11 15','','','',''),
        T4(2,'m','국화',5,'',1,3,'',''),
        T4(3,'s','한을',5,'',2,'','',''),
        T4(4,'s','박은경',3,'',1,1,'',''),
        T4(5,'s','최효경',3,'',1,1,'',''),
      ],
      tent2: ['6','7','8','9','10','11'].map(n => EMPTY(n)),
      tent8: [
        T4('A','L','김민선',10,'',4,'','',''),
        ...T8_ROWS.slice(1).map(n => EMPTY(n)),
      ],
      extra: [],
    };

    const slot15 = {
      summary: { bulmung_count:'', play_count:'', child_pool:'', adult_pool:'', total_pool:'', tent4:'', tent2:'', tent8:'', group20:'', group30:'', total:'' },
      tent4: [
        T4(0,'m','권민희',4,'11 15','','','',''),
        T4(1,'m','고정임',4,'11 15',1,1,'',''),
        T4(2,'m','김정현',6,'',2,'',1,''),
        T4(3,'m','박기범',6,'',2,2,'',''),
        T4(4,'m','김효정',5,'',1,2,'',''),
        T4(5,'m','천호진',5,'',1,3,'',''),
      ],
      tent2: [
        T4(6,'m','허지영',4,'',2,'','',''),
        T4(7,'m','김연서',4,'','','','',1),
        T4(8,'m','이지원',4,'','','','',''),
        EMPTY(9), EMPTY(10), EMPTY(11),
      ],
      tent8: [
        T4('A','L','유상림',8,'15 19','','','',''),
        T4('B','L','최대현',10,'',4,2,'',''),
        T4('C','L','강유나',8,'','','','',''),
        T4('D','L','박성미(박성미)',8,'',4,3,'',''),
        T4('E','L','한정은',7,'',2,4,'',''),
        T4('F','L','김시훈',7,'',2,'','',''),
        ...T8_ROWS.slice(6).map(n => EMPTY(n)),
      ],
      extra: [],
    };

    const slot19 = {
      summary: { bulmung_count:'', play_count:'', child_pool:'', adult_pool:'', total_pool:'', tent4:'', tent2:'', tent8:'', group20:'', group30:'', total:'' },
      tent4: [
        T4(0,'s','강태훈',7,'','','',1,''),
        T4(1,'m','구경모',4,'','','','',1),
        T4(2,'s','박종완',3,'','','','',''),
        T4(3,'s','한승주',2,'','','','',1),
        T4(4,'s','이다은',2,'','','','',''),
        T4(5,'s','김소영',2,'','','',1,1),
      ],
      tent2: [
        T4(6,'s','송태석',2,'','','',1,1),
        EMPTY(7), EMPTY(8), EMPTY(9), EMPTY(10), EMPTY(11),
      ],
      tent8: [
        T4('A','L','유상림',8,'15 19','','',1,''),
        T4('B','단체20','유인환',20,'','','','',''),
        T4('C','단체20','유인환','','','','','',''),
        ...T8_ROWS.slice(3).map(n => EMPTY(n)),
      ],
      extra: [],
    };

    for (const [ts, data] of [['11', slot11], ['15', slot15], ['19', slot19]]) {
      try {
        await client.execute({
          sql: "INSERT OR IGNORE INTO checklist_data (date, timeslot, data) VALUES ('2026-07-18', ?, ?)",
          args: [ts, JSON.stringify(data)]
        });
      } catch {}
    }
    console.log('7월 18일 인원체크리스트 초기 데이터 삽입 완료');
  }

  _db = wrap(client);
  return _db;
}

function getDb() { return _db; }
module.exports = { init, getDb };
