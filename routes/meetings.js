const express = require('express');
const router = express.Router();
const { getDb } = require('../db/database');

function auth(req, res, next) {
  if (!req.session?.user) return res.status(401).json({ error: '로그인 필요' });
  next();
}
function db() { return getDb(); }
function kst() {
  return new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Seoul' }).replace('T', ' ');
}

// 푸시 발송 헬퍼 (특정 user_id 목록)
async function sendPushToUsers(userIds, title, body, url) {
  if (!userIds?.length) return;
  try {
    const webpush = require('web-push');
    if (!process.env.VAPID_PUBLIC_KEY) return;
    webpush.setVapidDetails(
      `mailto:${process.env.VAPID_EMAIL || 'admin@beyondfarm.com'}`,
      process.env.VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY
    );
    const ph = userIds.map(() => '?').join(',');
    const subs = await db().prepare(
      `SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE user_id IN (${ph})`
    ).all(userIds);
    // FCM 토큰도 발송
    let fcm = null;
    try { const { getMessaging } = require('firebase-admin/messaging'); fcm = getMessaging(); } catch {}
    const fcmTokenRows = fcm ? await db().prepare(
      `SELECT token FROM fcm_tokens WHERE user_id IN (${ph})`
    ).all(userIds) : [];
    await Promise.allSettled([
      ...subs.map(s => webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify({ title, body, url })
      )),
      ...fcmTokenRows.map(r => fcm.send({ token: r.token, notification: { title, body }, data: { url } })),
    ]);
  } catch {}
}

// ── 회의 ─────────────────────────────────────────────────────────────

// 열람 가능 여부 — 관리자 또는 참여자(attendee_ids)만 허용
function canViewMeeting(user, meeting) {
  if (['admin','superadmin'].includes(user.role)) return true;
  try {
    const attendees = JSON.parse(meeting.attendee_ids || '[]').map(Number);
    return attendees.includes(user.id);
  } catch { return false; }
}

router.get('/', auth, async (req, res) => {
  try {
    const user = req.session.user;
    const rows = await db().prepare(
      `SELECT * FROM meetings ORDER BY scheduled_at DESC, created_at DESC`
    ).all();
    // 권한 필터
    const visible = rows.filter(m => canViewMeeting(user, m));
    // 각 회의의 task 미확인 수
    const result = await Promise.all(visible.map(async m => {
      const unack = await db().prepare(
        `SELECT COUNT(*) as cnt FROM meeting_tasks WHERE meeting_id=? AND assignee_id=? AND assignee_acknowledged_at IS NULL AND status NOT IN ('cancelled')`
      ).get(m.id, user.id);
      return { ...m, unacknowledged: unack?.cnt || 0 };
    }));
    res.json(result);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.post('/', auth, async (req, res) => {
  try {
    const user = req.session.user;
    if (!['admin','superadmin'].includes(user.role)) return res.status(403).json({ error: '관리자 권한 필요' });
    const { title, meeting_type, scheduled_at, attendee_ids, recorder_id, view_scope } = req.body;
    if (!title) return res.status(400).json({ error: '회의 제목 필수' });
    const r = await db().prepare(
      `INSERT INTO meetings (title, meeting_type, scheduled_at, attendee_ids, recorder_id, view_scope, created_by)
       VALUES (?,?,?,?,?,?,?)`
    ).run(title, meeting_type||'staff', scheduled_at||null,
      JSON.stringify(attendee_ids||[]), recorder_id||null,
      JSON.stringify(view_scope||[]), user.id);
    res.json({ id: r.lastInsertRowid });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.get('/:id', auth, async (req, res) => {
  try {
    const user = req.session.user;
    const meeting = await db().prepare(`SELECT * FROM meetings WHERE id=?`).get(req.params.id);
    if (!meeting) return res.status(404).json({ error: '회의를 찾을 수 없습니다' });
    if (!canViewMeeting(user, meeting)) return res.status(403).json({ error: '열람 권한 없음' });
    const agendas = await db().prepare(
      `SELECT * FROM meeting_agendas WHERE meeting_id=? ORDER BY sort_order, id`
    ).all(meeting.id);
    const tasks = await db().prepare(
      `SELECT t.*, u.name as assignee_name
       FROM meeting_tasks t
       LEFT JOIN users u ON u.id = t.assignee_id
       WHERE t.meeting_id=? ORDER BY t.created_at`
    ).all(meeting.id);
    const entries = await db().prepare(
      `SELECT * FROM meeting_transcript_entries WHERE meeting_id=? ORDER BY recorded_at, id`
    ).all(meeting.id);
    res.json({ ...meeting, agendas, tasks, entries });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.put('/:id', auth, async (req, res) => {
  try {
    const user = req.session.user;
    if (!['admin','superadmin'].includes(user.role)) return res.status(403).json({ error: '관리자 권한 필요' });
    const { title, meeting_type, scheduled_at, status, attendee_ids, recorder_id, view_scope } = req.body;
    await db().prepare(
      `UPDATE meetings SET title=?,meeting_type=?,scheduled_at=?,status=?,attendee_ids=?,recorder_id=?,view_scope=?,updated_at=? WHERE id=?`
    ).run(title, meeting_type||'staff', scheduled_at||null, status||'preparing',
      JSON.stringify(attendee_ids||[]), recorder_id||null,
      JSON.stringify(view_scope||[]), kst(), req.params.id);
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.delete('/:id', auth, async (req, res) => {
  try {
    if (!['admin','superadmin'].includes(req.session.user.role)) return res.status(403).json({ error: '관리자 권한 필요' });
    await db().prepare(`DELETE FROM meetings WHERE id=?`).run(req.params.id);
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// 회의 노트 저장 (자동저장용)
router.put('/:id/notes', auth, async (req, res) => {
  try {
    const { notes } = req.body;
    await db().prepare(`UPDATE meetings SET notes=?, updated_at=? WHERE id=?`).run(notes ?? '', kst(), req.params.id);
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// 음성 녹취 항목 추가 (각 기기에서 최종 인식된 텍스트를 저장)
router.post('/:id/transcript/entries', auth, async (req, res) => {
  try {
    const user = req.session.user;
    const { text, recorded_at } = req.body;
    if (!text?.trim()) return res.status(400).json({ error: '텍스트 없음' });
    const r = await db().prepare(
      `INSERT INTO meeting_transcript_entries (meeting_id, user_id, speaker_name, text, recorded_at) VALUES (?,?,?,?,?)`
    ).run(req.params.id, user.id, user.name, text.trim(), recorded_at || kst());
    const entry = { id: r.lastInsertRowid, meeting_id: parseInt(req.params.id), user_id: user.id, speaker_name: user.name, text: text.trim(), recorded_at: recorded_at || kst() };
    // WebSocket으로 실시간 브로드캐스트
    if (global.wsBroadcast) global.wsBroadcast({ type: 'meeting_transcript', entry });
    res.json({ ok: true, entry });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// AI 안건 추출
router.post('/:id/extract-agendas', auth, async (req, res) => {
  try {
    const meeting = await db().prepare('SELECT * FROM meetings WHERE id=?').get(req.params.id);
    if (!meeting) return res.status(404).json({ error: '회의를 찾을 수 없습니다' });
    const notes = meeting.notes || '';
    if (!notes.trim()) return res.status(400).json({ error: '노트 내용이 없습니다' });

    let agendas = [];
    if (process.env.ANTHROPIC_API_KEY) {
      // Claude API로 안건 추출
      const https = require('https');
      const payload = JSON.stringify({
        model: 'claude-haiku-4-5',
        max_tokens: 1024,
        messages: [{
          role: 'user',
          content: `다음 회의 노트에서 주요 안건/결정사항/액션아이템을 한국어로 추출해주세요. JSON 배열로만 답하세요. 형식: [{"title":"안건제목","status":"decided|discussing|deferred","memo":"핵심내용 1-2문장"}]\n\n회의 노트:\n${notes.slice(0,3000)}`
        }]
      });
      const result = await new Promise((resolve, reject) => {
        const req2 = https.request({
          hostname: 'api.anthropic.com', path: '/v1/messages', method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'Content-Length': Buffer.byteLength(payload) }
        }, r => { let d = ''; r.on('data', c => d += c); r.on('end', () => resolve(JSON.parse(d))); });
        req2.on('error', reject); req2.write(payload); req2.end();
      });
      const text = result.content?.[0]?.text || '[]';
      const match = text.match(/\[[\s\S]*\]/);
      if (match) agendas = JSON.parse(match[0]);
    } else {
      // 폴백: 줄 단위로 간단 추출
      const lines = notes.split('\n').filter(l => l.trim().length > 10);
      agendas = lines.slice(0, 10).map(l => ({ title: l.trim().slice(0, 60), status: 'discussing', memo: '' }));
    }

    // DB에 저장
    const existing = await db().prepare('SELECT COUNT(*) as cnt FROM meeting_agendas WHERE meeting_id=?').get(req.params.id);
    let sort = existing?.cnt || 0;
    for (const ag of agendas) {
      await db().prepare(`INSERT INTO meeting_agendas (meeting_id, title, status, memo, sort_order) VALUES (?,?,?,?,?)`
      ).run(req.params.id, ag.title, ag.status || 'discussing', ag.memo || '', sort++);
    }
    res.json({ count: agendas.length, agendas });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── 음성 녹취에서 안건 추출 ──────────────────────────────────────────
router.post('/:id/extract-agendas-from-transcript', auth, async (req, res) => {
  try {
    const entries = await db().prepare(
      `SELECT speaker_name, text, recorded_at FROM meeting_transcript_entries WHERE meeting_id=? ORDER BY recorded_at, id`
    ).all(req.params.id);
    if (!entries.length) return res.status(400).json({ error: '음성 녹취 내용이 없습니다' });

    const transcript = entries.map(e => `${e.speaker_name}: ${e.text}`).join('\n');
    let agendas = [];

    if (process.env.ANTHROPIC_API_KEY) {
      const https = require('https');
      const payload = JSON.stringify({
        model: 'claude-haiku-4-5',
        max_tokens: 1024,
        messages: [{
          role: 'user',
          content: `다음 회의 음성 녹취록에서 주요 안건/결정사항/액션아이템을 추출해주세요. JSON 배열로만 답하세요. 형식: [{"title":"안건제목","status":"decided|discussing|deferred","memo":"핵심내용 1-2문장","source":"transcript"}]\n\n녹취록:\n${transcript.slice(0,4000)}`
        }]
      });
      const result = await new Promise((resolve, reject) => {
        const req2 = https.request({
          hostname: 'api.anthropic.com', path: '/v1/messages', method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'Content-Length': Buffer.byteLength(payload) }
        }, r => { let d = ''; r.on('data', c => d += c); r.on('end', () => resolve(JSON.parse(d))); });
        req2.on('error', reject); req2.write(payload); req2.end();
      });
      const text = result.content?.[0]?.text || '[]';
      const match = text.match(/\[[\s\S]*\]/);
      if (match) agendas = JSON.parse(match[0]);
    } else {
      // 폴백: 발화 단위로 간단 추출
      const lines = transcript.split('\n').filter(l => l.trim().length > 15);
      agendas = lines.slice(0, 10).map(l => ({ title: l.trim().slice(0, 60), status: 'discussing', memo: '', source: 'transcript' }));
    }

    const existing = await db().prepare('SELECT COUNT(*) as cnt FROM meeting_agendas WHERE meeting_id=?').get(req.params.id);
    let sort = existing?.cnt || 0;
    for (const ag of agendas) {
      await db().prepare(
        `INSERT INTO meeting_agendas (meeting_id, title, status, memo, sort_order) VALUES (?,?,?,?,?)`
      ).run(req.params.id, ag.title, ag.status || 'discussing', (ag.memo || '') + ' [음성]', sort++);
    }
    res.json({ count: agendas.length });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── 안건 ──────────────────────────────────────────────────────────────

router.post('/:meetingId/agendas', auth, async (req, res) => {
  try {
    const { title, sort_order } = req.body;
    if (!title) return res.status(400).json({ error: '안건 제목 필수' });
    const r = await db().prepare(
      `INSERT INTO meeting_agendas (meeting_id, title, sort_order) VALUES (?,?,?)`
    ).run(req.params.meetingId, title, sort_order||0);
    res.json({ id: r.lastInsertRowid });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.put('/:meetingId/agendas/:id', auth, async (req, res) => {
  try {
    const { title, status, memo, sort_order } = req.body;
    await db().prepare(
      `UPDATE meeting_agendas SET title=?,status=?,memo=?,sort_order=?,updated_at=? WHERE id=? AND meeting_id=?`
    ).run(title, status||'discussing', memo??'', sort_order??0, kst(), req.params.id, req.params.meetingId);
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.delete('/:meetingId/agendas/:id', auth, async (req, res) => {
  try {
    await db().prepare(`DELETE FROM meeting_agendas WHERE id=? AND meeting_id=?`).run(req.params.id, req.params.meetingId);
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── 업무 ──────────────────────────────────────────────────────────────

router.post('/:meetingId/tasks', auth, async (req, res) => {
  try {
    const user = req.session.user;
    const { agenda_id, title, description, assignee_id, due_date, due_unset,
            completion_criteria, priority, view_scope, public_description } = req.body;
    if (!title) return res.status(400).json({ error: '업무 제목 필수' });
    const r = await db().prepare(
      `INSERT INTO meeting_tasks
       (meeting_id, agenda_id, title, description, assignee_id, due_date, due_unset,
        completion_criteria, priority, view_scope, public_description, created_by)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`
    ).run(req.params.meetingId, agenda_id||null, title, description||'',
      assignee_id||null, due_date||null, due_unset?1:0,
      completion_criteria||'', priority||'normal',
      view_scope||'staff_public', public_description||'', user.id);

    // 담당자 푸시 알림
    if (assignee_id) {
      const assignee = await db().prepare('SELECT name FROM users WHERE id=?').get(assignee_id);
      const meeting = await db().prepare('SELECT title FROM meetings WHERE id=?').get(req.params.meetingId);
      sendPushToUsers([assignee_id],
        `📋 업무 배정 — ${assignee?.name||''}`,
        `${title} (${meeting?.title||'회의'})`,
        '/meetings'
      ).catch(() => {});
    }
    res.json({ id: r.lastInsertRowid });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// 업무 수정
router.put('/tasks/:id', auth, async (req, res) => {
  try {
    const user = req.session.user;
    const old = await db().prepare('SELECT * FROM meeting_tasks WHERE id=?').get(req.params.id);
    if (!old) return res.status(404).json({ error: '업무를 찾을 수 없습니다' });
    const { title, description, assignee_id, due_date, due_unset,
            completion_criteria, priority, status, view_scope, public_description } = req.body;

    // 변경 이력 기록
    const fields = { title, assignee_id, due_date, status, priority };
    for (const [field, newVal] of Object.entries(fields)) {
      const oldVal = String(old[field]??'');
      if (String(newVal??'') !== oldVal) {
        await db().prepare(
          `INSERT INTO meeting_task_history (task_id, changed_by, field_name, old_value, new_value) VALUES (?,?,?,?,?)`
        ).run(req.params.id, user.id, field, oldVal, String(newVal??''));
      }
    }

    await db().prepare(
      `UPDATE meeting_tasks SET title=?,description=?,assignee_id=?,due_date=?,due_unset=?,
       completion_criteria=?,priority=?,status=?,view_scope=?,public_description=?,updated_at=? WHERE id=?`
    ).run(title, description||'', assignee_id||null, due_date||null, due_unset?1:0,
      completion_criteria||'', priority||'normal', status||old.status,
      view_scope||old.view_scope, public_description||'', kst(), req.params.id);

    // 담당자 변경 시 새 담당자에게 알림
    if (assignee_id && assignee_id !== old.assignee_id) {
      const meeting = await db().prepare('SELECT title FROM meetings WHERE id=?').get(old.meeting_id);
      sendPushToUsers([assignee_id], `📋 업무 배정 — 신규`, title, '/meetings').catch(() => {});
    }
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// 업무 확인 (acknowledge)
router.post('/tasks/:id/acknowledge', auth, async (req, res) => {
  try {
    const user = req.session.user;
    const task = await db().prepare('SELECT * FROM meeting_tasks WHERE id=?').get(req.params.id);
    if (!task) return res.status(404).json({ error: '업무를 찾을 수 없습니다' });
    if (task.assignee_id !== user.id && !['admin','superadmin'].includes(user.role))
      return res.status(403).json({ error: '권한 없음' });
    await db().prepare(
      `UPDATE meeting_tasks SET assignee_acknowledged_at=?, status='acknowledged', updated_at=? WHERE id=?`
    ).run(kst(), kst(), req.params.id);
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// 업무 상태 보고
router.post('/tasks/:id/report', auth, async (req, res) => {
  try {
    const user = req.session.user;
    const task = await db().prepare('SELECT * FROM meeting_tasks WHERE id=?').get(req.params.id);
    if (!task) return res.status(404).json({ error: '업무를 찾을 수 없습니다' });
    const isAssignee = task.assignee_id === user.id;
    const isAdmin = ['admin','superadmin'].includes(user.role);
    if (!isAssignee && !isAdmin) return res.status(403).json({ error: '권한 없음' });
    const { status, comment } = req.body;
    await db().prepare(
      `UPDATE meeting_tasks SET status=?,updated_at=? WHERE id=?`
    ).run(status, kst(), req.params.id);
    await db().prepare(
      `INSERT INTO meeting_task_history (task_id, changed_by, field_name, old_value, new_value) VALUES (?,?,?,?,?)`
    ).run(req.params.id, user.id, 'status', task.status, status + (comment ? ` | ${comment}` : ''));

    const admins = await db().prepare(`SELECT id FROM users WHERE role IN ('admin','superadmin')`).all();
    if (status === 'support_needed') {
      sendPushToUsers(admins.map(a=>a.id), `🆘 지원 요청 — ${user.name}`, task.title, '/meetings').catch(() => {});
    }
    if (status === 'completed' && !isAdmin) {
      sendPushToUsers(admins.map(a=>a.id), `✅ 업무 완료 — ${user.name}`, task.title, '/meetings').catch(() => {});
    }
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.delete('/tasks/:id', auth, async (req, res) => {
  try {
    if (!['admin','superadmin'].includes(req.session.user.role)) return res.status(403).json({ error: '관리자 권한 필요' });
    await db().prepare(`DELETE FROM meeting_tasks WHERE id=?`).run(req.params.id);
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── 내 업무 목록 ──────────────────────────────────────────────────────
router.get('/my/tasks', auth, async (req, res) => {
  try {
    const user = req.session.user;
    const rows = await db().prepare(
      `SELECT t.*, m.title as meeting_title, a.title as agenda_title,
              u.name as assignee_name
       FROM meeting_tasks t
       LEFT JOIN meetings m ON m.id = t.meeting_id
       LEFT JOIN meeting_agendas a ON a.id = t.agenda_id
       LEFT JOIN users u ON u.id = t.assignee_id
       WHERE t.assignee_id=? AND t.status NOT IN ('cancelled')
       ORDER BY
         CASE WHEN t.due_date IS NULL OR t.due_unset=1 THEN 1 ELSE 0 END,
         t.due_date ASC, t.priority DESC, t.created_at DESC`
    ).all(user.id);
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── 관리 현황 (admin) ─────────────────────────────────────────────────
router.get('/admin/overview', auth, async (req, res) => {
  try {
    if (!['admin','superadmin'].includes(req.session.user.role)) return res.status(403).json({ error: '관리자 권한 필요' });
    const today = new Date().toISOString().slice(0,10);
    const [overdue, unack, support] = await Promise.all([
      db().prepare(
        `SELECT t.*, u.name as assignee_name, m.title as meeting_title
         FROM meeting_tasks t LEFT JOIN users u ON u.id=t.assignee_id
         LEFT JOIN meetings m ON m.id=t.meeting_id
         WHERE t.due_date < ? AND t.due_unset=0 AND t.status NOT IN ('completed','cancelled')
         ORDER BY t.due_date`
      ).all(today),
      db().prepare(
        `SELECT t.*, u.name as assignee_name, m.title as meeting_title
         FROM meeting_tasks t LEFT JOIN users u ON u.id=t.assignee_id
         LEFT JOIN meetings m ON m.id=t.meeting_id
         WHERE t.assignee_id IS NOT NULL AND t.assignee_acknowledged_at IS NULL AND t.status NOT IN ('cancelled')
         ORDER BY t.created_at`
      ).all(),
      db().prepare(
        `SELECT t.*, u.name as assignee_name, m.title as meeting_title
         FROM meeting_tasks t LEFT JOIN users u ON u.id=t.assignee_id
         LEFT JOIN meetings m ON m.id=t.meeting_id
         WHERE t.status='support_needed' ORDER BY t.updated_at DESC`
      ).all(),
    ]);
    res.json({ overdue, unacknowledged: unack, support_needed: support });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── 대표 요약 ─────────────────────────────────────────────────────────
router.get('/admin/summary', auth, async (req, res) => {
  try {
    if (!['admin','superadmin'].includes(req.session.user.role)) return res.status(403).json({ error: '관리자 권한 필요' });
    const today = new Date().toISOString().slice(0,10);
    const weekAgo = new Date(Date.now() - 7*24*60*60*1000).toISOString().slice(0,10);
    const [weekMeetings, activeTasks, overdueTasks, byAssignee] = await Promise.all([
      db().prepare(`SELECT COUNT(*) as cnt FROM meetings WHERE DATE(scheduled_at) >= ?`).get(weekAgo),
      db().prepare(`SELECT COUNT(*) as cnt FROM meeting_tasks WHERE status NOT IN ('completed','cancelled')`).get(),
      db().prepare(`SELECT COUNT(*) as cnt FROM meeting_tasks WHERE due_date < ? AND due_unset=0 AND status NOT IN ('completed','cancelled')`).get(today),
      db().prepare(
        `SELECT u.name, u.id,
           COUNT(t.id) as total,
           SUM(CASE WHEN t.status='completed' THEN 1 ELSE 0 END) as done,
           SUM(CASE WHEN t.due_date < ? AND t.due_unset=0 AND t.status NOT IN ('completed','cancelled') THEN 1 ELSE 0 END) as overdue
         FROM meeting_tasks t LEFT JOIN users u ON u.id=t.assignee_id
         WHERE t.status NOT IN ('cancelled') AND t.assignee_id IS NOT NULL
         GROUP BY t.assignee_id ORDER BY total DESC LIMIT 10`
      ).all(today),
    ]);
    res.json({
      week_meetings: weekMeetings.cnt,
      active_tasks: activeTasks.cnt,
      overdue_tasks: overdueTasks.cnt,
      by_assignee: byAssignee,
    });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

module.exports = router;
