// meetings.js v20261130e
const Meetings = {
  _meetings: [],
  _current: null,
  _employees: [],
  _notesTimer: null,
  _speechRec: null,
  _recording: false,
  _recStartTime: null,
  _recTimerInterval: null,
  _wsHandler: null,

  async render(params = {}) {
    const content = document.getElementById('content');
    content.innerHTML = `<div id="meetings-wrap" style="max-width:1100px;margin:0 auto;padding:16px 12px"></div>`;
    try {
      const raw = await API.get('/api/employees');
      const all = Array.isArray(raw) ? raw : (raw.employees || []);
      this._employees = all.filter(e => e.status !== 'inactive');
    } catch { this._employees = []; }
    if (params.meetingId) await this._renderDetail(params.meetingId);
    else await this._renderList();
  },

  // ── 목록 ───────────────────────────────────────────────────────────
  async _renderList() {
    const wrap = document.getElementById('meetings-wrap');
    try { this._meetings = await API.get('/api/meetings'); }
    catch (e) { wrap.innerHTML = `<div class="empty-state">데이터를 불러오지 못했습니다: ${e.message}</div>`; return; }

    const isAdmin = ['admin','superadmin'].includes(App.user?.role);
    wrap.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px">
        <h2 style="font-size:18px;font-weight:700;color:#1e293b;margin:0">📝 회의록</h2>
        ${isAdmin ? `<button class="btn btn-primary btn-sm" onclick="Meetings._openCreateModal()" style="font-size:13px">+ 회의 등록</button>` : ''}
      </div>
      ${isAdmin ? '<div id="summary-cards" style="margin-bottom:16px"></div>' : ''}
      <div id="meetings-list"></div>`;
    this._renderListItems();
    if (isAdmin) this._loadSummary();
  },

  _renderListItems() {
    const list = document.getElementById('meetings-list');
    if (!this._meetings.length) {
      list.innerHTML = '<div style="padding:40px;text-align:center;color:#94a3b8">등록된 회의가 없습니다</div>';
      return;
    }
    const sc = { preparing:'#64748b', in_progress:'#2563eb', completed:'#16a34a', cancelled:'#dc2626' };
    const sl = { preparing:'준비중', in_progress:'진행중', completed:'완료', cancelled:'취소' };
    const tl = { staff:'전체회의', executive:'임원회의', team:'팀회의', etc:'기타' };
    list.innerHTML = this._meetings.map(m => {
      const badge = m.unacknowledged > 0 ? `<span style="background:#ef4444;color:#fff;border-radius:9px;padding:1px 7px;font-size:11px;font-weight:700;margin-left:6px">${m.unacknowledged}</span>` : '';
      const dateStr = m.scheduled_at ? m.scheduled_at.slice(0,16).replace('T',' ') : '날짜 미정';
      let attendeeNames = '';
      try {
        const ids = JSON.parse(m.attendee_ids || '[]');
        attendeeNames = ids.map(id => this._employees.find(e => e.id == id)?.name).filter(Boolean).join(', ');
      } catch {}
      return `
        <div onclick="Meetings._renderDetail(${m.id})"
          style="background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:16px;margin-bottom:10px;cursor:pointer;transition:box-shadow .15s"
          onmouseover="this.style.boxShadow='0 2px 12px rgba(0,0,0,.08)'" onmouseout="this.style.boxShadow=''">
          <div style="display:flex;justify-content:space-between;align-items:flex-start">
            <div>
              <span style="font-size:11px;color:#64748b;font-weight:600">${tl[m.meeting_type]||''}</span>
              <div style="font-size:15px;font-weight:700;color:#1e293b;margin:4px 0">${this._esc(m.title)}${badge}</div>
              <div style="font-size:12px;color:#94a3b8">${dateStr}${attendeeNames ? ' · ' + attendeeNames : ''}</div>
            </div>
            <span style="font-size:11px;font-weight:700;color:${sc[m.status]||'#64748b'};background:${(sc[m.status]||'#64748b')}18;padding:3px 10px;border-radius:20px;white-space:nowrap">${sl[m.status]||m.status}</span>
          </div>
        </div>`;
    }).join('');
  },

  // ── 대표 요약 카드 ────────────────────────────────────────────────
  async _loadSummary() {
    const el = document.getElementById('summary-cards');
    if (!el) return;
    try {
      const s = await API.get('/api/meetings/admin/summary');
      const cards = [
        { label: '이번주 회의', value: s.week_meetings, color: '#2563eb', icon: '📅' },
        { label: '진행중 업무', value: s.active_tasks, color: '#f59e0b', icon: '📋' },
        { label: '지연 업무', value: s.overdue_tasks, color: '#ef4444', icon: '⚠️' },
      ];
      el.innerHTML = `
        <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-bottom:4px">
          ${cards.map(c => `
            <div style="background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:12px 14px;border-top:3px solid ${c.color}">
              <div style="font-size:11px;color:#94a3b8;margin-bottom:4px">${c.icon} ${c.label}</div>
              <div style="font-size:22px;font-weight:800;color:${c.color}">${c.value}</div>
            </div>`).join('')}
        </div>
        ${s.by_assignee.length ? `
        <div style="background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:12px 14px">
          <div style="font-size:12px;font-weight:700;color:#475569;margin-bottom:8px">👤 담당자별 업무 현황</div>
          <div style="display:flex;flex-wrap:wrap;gap:8px">
            ${s.by_assignee.map(p => {
              const overdueTag = p.overdue > 0 ? `<span style="font-size:10px;color:#ef4444;font-weight:700"> ⚠️${p.overdue}</span>` : '';
              return `<div style="font-size:12px;padding:4px 10px;border-radius:20px;background:#f8fafc;border:1px solid #e2e8f0;color:#374151">
                <b>${this._esc(p.name)}</b> <span style="color:#94a3b8">${p.done}/${p.total}</span>${overdueTag}
              </div>`;
            }).join('')}
          </div>
        </div>` : ''}`;
    } catch {}
  },

  // ── 상세: 메모장 + 업무 ────────────────────────────────────────────
  async _renderDetail(meetingId) {
    const wrap = document.getElementById('meetings-wrap');
    wrap.innerHTML = `<div style="text-align:center;padding:40px;color:#94a3b8">불러오는 중…</div>`;
    this._stopRecording();
    this._disconnectTranscriptWs();
    clearTimeout(this._notesTimer);
    let m;
    try { m = await API.get(`/api/meetings/${meetingId}`); }
    catch (e) { wrap.innerHTML = `<div class="empty-state">${e.message}</div>`; return; }
    this._current = m;
    this._buildDetailUI(m);
  },

  _buildDetailUI(m) {
    const wrap = document.getElementById('meetings-wrap');
    const isAdmin = ['admin','superadmin'].includes(App.user?.role);
    const sl = { preparing:'준비중', in_progress:'진행중', completed:'완료' };
    const sc = { preparing:'#64748b', in_progress:'#2563eb', completed:'#16a34a' };

    // 참여자 목록
    let attendees = [];
    try {
      const ids = JSON.parse(m.attendee_ids || '[]');
      attendees = ids.map(id => this._employees.find(e => e.id == id)).filter(Boolean);
    } catch {}
    const attendeeChips = attendees.map(e =>
      `<span style="background:#f1f5f9;border-radius:20px;padding:3px 10px;font-size:12px;color:#475569">${this._esc(e.name)}</span>`
    ).join('');

    // transcript 로드
    try { this._transcript = JSON.parse(m.transcript || '[]'); } catch { this._transcript = []; }
    this._currentSpeaker = attendees[0] || null;

    const statusBtns = isAdmin ? Object.entries(sl).map(([s, l]) =>
      `<button onclick="Meetings._setStatus('${s}')"
        style="font-size:11px;padding:4px 12px;border-radius:6px;border:1px solid ${m.status===s?sc[s]:'#e2e8f0'};
               background:${m.status===s?sc[s]:'#f8fafc'};color:${m.status===s?'#fff':'#64748b'};cursor:pointer;font-weight:600">${l}</button>`
    ).join('') : '';

    wrap.innerHTML = `
      <!-- 헤더 -->
      <div style="display:flex;align-items:flex-start;gap:8px;margin-bottom:14px">
        <button onclick="Meetings._renderList()" style="background:none;border:none;font-size:20px;cursor:pointer;color:#64748b;padding:4px;flex-shrink:0;margin-top:2px">‹</button>
        <div style="flex:1">
          <div style="font-size:11px;color:#94a3b8;margin-bottom:3px">${{staff:'전체회의',executive:'임원회의',team:'팀회의',etc:'기타'}[m.meeting_type]||''} · ${m.scheduled_at?m.scheduled_at.slice(0,16).replace('T',' '):'날짜 미정'}</div>
          <div style="font-size:17px;font-weight:700;color:#1e293b;margin-bottom:6px">${this._esc(m.title)}</div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">
            ${statusBtns}
            ${isAdmin ? `<button onclick="Meetings._openEditModal()" style="font-size:11px;padding:4px 10px;border:1px solid #e2e8f0;border-radius:6px;background:#f8fafc;cursor:pointer;color:#64748b">수정</button>` : ''}
          </div>
          ${attendeeChips ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">${attendeeChips}</div>` : ''}
        </div>
      </div>

      <!-- 2단 레이아웃 -->
      <div id="detail-panels" style="display:grid;grid-template-columns:1fr 320px;gap:12px;align-items:start">

        <!-- 왼쪽: 메모 + 음성 녹취 (각각 독립 패널) -->
        <div style="display:flex;flex-direction:column;gap:12px">

          <!-- 메모 패널 -->
          <div style="background:#fff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden">
            <div style="display:flex;justify-content:space-between;align-items:center;padding:10px 14px;border-bottom:1px solid #e2e8f0;background:#fafafa">
              <span style="font-size:13px;font-weight:700;color:#1e293b">📄 메모</span>
              <div style="display:flex;align-items:center;gap:8px">
                <span id="notes-status" style="font-size:11px;color:#94a3b8"></span>
                ${isAdmin ? `<button onclick="Meetings._extractAgendas()"
                  style="font-size:12px;padding:5px 12px;border-radius:6px;border:1px solid #7c3aed;background:#faf5ff;cursor:pointer;color:#7c3aed;font-weight:600">
                  ✨ AI 안건 추출</button>` : ''}
              </div>
            </div>
            <textarea id="meeting-notes"
              style="width:100%;min-height:360px;padding:16px;border:none;outline:none;font-size:14px;line-height:1.7;resize:vertical;font-family:inherit;color:#374151;box-sizing:border-box"
              placeholder="회의 내용을 자유롭게 메모하세요.&#10;&#10;결정사항, 아이디어, 참고사항 등을 기록하면&#10;AI 안건 추출로 정리할 수 있습니다."
              oninput="Meetings._scheduleNoteSave()">${this._esc(m.notes||'')}</textarea>
          </div>

          <!-- 음성 녹취 패널 -->
          <div style="background:#fff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden">
            <div style="padding:10px 14px;border-bottom:1px solid #e2e8f0;background:#fafafa">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
                <span style="font-size:13px;font-weight:700;color:#1e293b">🎙️ 음성 녹취</span>
                <div style="display:flex;align-items:center;gap:10px">
                  <button id="btn-rec" onclick="Meetings._toggleRecording()"
                    style="font-size:13px;padding:7px 18px;border-radius:8px;border:1px solid #e2e8f0;background:#f8fafc;cursor:pointer;color:#475569;font-weight:600">
                    🎙️ 녹음 시작
                  </button>
                  <span id="rec-timer" style="font-size:13px;font-weight:700;color:#94a3b8;font-variant-numeric:tabular-nums">00:00:00</span>
                  <span id="rec-state" style="font-size:11px;color:#94a3b8"></span>
                </div>
              </div>
              <div style="font-size:12px;color:#475569">
                💡 <b>각자 본인 계정으로 접속</b>해서 녹음하면 화자가 자동으로 구분됩니다.
                <span style="color:#94a3b8;margin-left:6px">지금 말하는 사람: <b style="color:#2563eb">${this._esc(App.user?.name||'')}</b></span>
              </div>
            </div>
            <!-- 실시간 interim -->
            <div id="rec-interim-wrap" style="display:none;padding:6px 14px;background:#fef3c7;border-bottom:1px solid #fde68a;font-size:12px;color:#92400e;font-style:italic">
              <b id="rec-speaker-label">${this._esc(App.user?.name||'')}</b>: <span id="rec-interim"></span>
            </div>
            <!-- 녹취록 (읽기 전용, 실시간) -->
            <div id="transcript-area"
              style="min-height:280px;max-height:400px;overflow-y:auto;padding:12px 14px;font-size:13px;line-height:1.8;color:#374151"></div>
            <!-- 음성 AI 추출 -->
            ${isAdmin ? `<div style="padding:8px 14px;border-top:1px solid #f1f5f9;text-align:right">
              <button id="btn-extract-transcript" onclick="Meetings._extractAgendasFromTranscript()"
                style="font-size:12px;padding:5px 12px;border-radius:6px;border:1px solid #0891b2;background:#f0f9ff;cursor:pointer;color:#0891b2;font-weight:600">
                ✨ 음성에서 안건 추출</button>
            </div>` : ''}
          </div>

        </div>

        <!-- 오른쪽: 업무 + 안건 -->
        <div>
          <div style="background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:14px">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">
              <span style="font-size:13px;font-weight:700;color:#1e293b">✅ 배정 업무</span>
              ${isAdmin ? `<button onclick="Meetings._openAddTask()" style="font-size:11px;padding:4px 10px;border:1px solid #e2e8f0;border-radius:6px;background:#f8fafc;cursor:pointer;color:#475569">+ 추가</button>` : ''}
            </div>
            <div id="task-list"></div>
          </div>
          <div style="background:#fff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;margin-top:10px">
            <div style="display:flex;justify-content:space-between;align-items:center;padding:12px 14px;border-bottom:1px solid #f1f5f9">
              <span style="font-size:13px;font-weight:700;color:#1e293b">📋 안건/결정사항</span>
              ${isAdmin ? `<button onclick="Meetings._openAddAgenda()" style="font-size:11px;padding:4px 10px;border:1px solid #e2e8f0;border-radius:6px;background:#f8fafc;cursor:pointer;color:#475569">+ 추가</button>` : ''}
            </div>
            <div id="agenda-list"></div>
            <!-- 일괄 업무 배정 패널 -->
            <div id="agenda-assign-panel" style="display:none;border-top:2px solid #2563eb;padding:12px 14px;background:#f8fafc">
              <div style="font-size:12px;font-weight:700;color:#2563eb;margin-bottom:10px">선택한 안건에 업무 배정</div>
              <div style="display:flex;flex-direction:column;gap:8px">
                <div>
                  <label style="font-size:11px;color:#64748b;display:block;margin-bottom:5px">담당자 (복수 선택 가능)</label>
                  <div id="ag-bulk-assignees" style="display:flex;flex-wrap:wrap;gap:6px 10px;padding:8px 10px;border:1px solid #e2e8f0;border-radius:7px;background:#fff;max-height:120px;overflow-y:auto"></div>
                </div>
                <div>
                  <label style="font-size:11px;color:#64748b;display:block;margin-bottom:3px">기한</label>
                  <div style="display:flex;align-items:center;gap:8px">
                    <input id="ag-bulk-due" type="date" class="form-control" style="font-size:13px;flex:1">
                    <label style="font-size:12px;white-space:nowrap;display:flex;align-items:center;gap:4px">
                      <input type="checkbox" id="ag-bulk-nodue" onchange="document.getElementById('ag-bulk-due').disabled=this.checked"> 기한 없음
                    </label>
                  </div>
                </div>
                <div>
                  <label style="font-size:11px;color:#64748b;display:block;margin-bottom:3px">완료 기준</label>
                  <input id="ag-bulk-criteria" class="form-control" style="font-size:13px" placeholder="예: 보고서 제출 완료">
                </div>
                <div>
                  <label style="font-size:11px;color:#64748b;display:block;margin-bottom:3px">우선순위</label>
                  <select id="ag-bulk-priority" class="form-control" style="font-size:13px">
                    <option value="low">낮음</option>
                    <option value="normal" selected>보통</option>
                    <option value="high">높음</option>
                  </select>
                </div>
                <div style="display:flex;gap:6px;margin-top:4px">
                  <button onclick="Meetings._bulkAssignTasks()"
                    style="flex:1;padding:8px;border-radius:7px;border:none;background:#2563eb;color:#fff;font-size:13px;font-weight:700;cursor:pointer">
                    저장
                  </button>
                  <button onclick="Meetings._clearAgendaChecks()"
                    style="padding:8px 14px;border-radius:7px;border:1px solid #e2e8f0;background:#fff;color:#64748b;font-size:13px;cursor:pointer">
                    취소
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>`;

    if (window.innerWidth < 760) {
      document.getElementById('detail-panels').style.gridTemplateColumns = '1fr';
    }

    this._renderEntries(m.entries || []);
    this._renderTasks(m.tasks || []);
    this._renderAgendas(m.agendas || []);
    this._connectTranscriptWs(m.id);
  },

  // ── WebSocket — 녹취 실시간 수신 ───────────────────────────────────
  _connectTranscriptWs(meetingId) {
    this._disconnectTranscriptWs();
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}`);
    this._wsHandler = ws;
    ws.onmessage = (e) => {
      try {
        const data = JSON.parse(e.data);
        if (data.type !== 'meeting_transcript') return;
        if (data.entry.meeting_id !== meetingId) return;
        this._appendEntryToView(data.entry);
      } catch {}
    };
    ws.onerror = () => {};
    ws.onclose = () => {
      if (this._current?.id === meetingId) {
        setTimeout(() => this._connectTranscriptWs(meetingId), 3000);
      }
    };
  },

  _disconnectTranscriptWs() {
    if (this._wsHandler) { try { this._wsHandler.close(); } catch {} this._wsHandler = null; }
  },

  // ── 녹취 항목 렌더 ────────────────────────────────────────────────
  _speakerColors: {},
  _speakerColorIdx: 0,
  _colorPalette: ['#2563eb','#16a34a','#dc2626','#9333ea','#ea580c','#0891b2','#b45309','#0f766e'],

  _getSpeakerColor(name) {
    if (!this._speakerColors[name]) {
      this._speakerColors[name] = this._colorPalette[this._speakerColorIdx++ % this._colorPalette.length];
    }
    return this._speakerColors[name];
  },

  _renderEntries(entries) {
    // 색상 초기화
    this._speakerColors = {};
    this._speakerColorIdx = 0;
    const area = document.getElementById('transcript-area');
    if (!area) return;
    if (!entries.length) {
      area.innerHTML = '<div style="color:#94a3b8;text-align:center;padding:40px 0;font-size:13px">각자 본인 기기에서 녹음 시작 후<br>말하면 여기에 쌓입니다</div>';
      return;
    }
    area.innerHTML = entries.map(e => this._entryHtml(e)).join('');
    area.scrollTop = area.scrollHeight;
  },

  _entryHtml(e) {
    const color = this._getSpeakerColor(e.speaker_name);
    const time = (e.recorded_at||'').slice(11,19);
    return `<div style="margin-bottom:10px">
      <span style="font-size:11px;font-weight:700;color:${color}">${this._esc(e.speaker_name)}</span>
      <span style="font-size:10px;color:#cbd5e1;margin-left:6px">${time}</span>
      <div style="margin-top:3px;padding-left:8px;border-left:3px solid ${color}44;color:#374151;font-size:13px;line-height:1.6">${this._esc(e.text)}</div>
    </div>`;
  },

  _appendEntryToView(entry) {
    const area = document.getElementById('transcript-area');
    if (!area) return;
    // 빈 상태 메시지 제거
    if (area.querySelector('div[style*="color:#94a3b8"]') && !area.querySelector('[data-entry]')) {
      area.innerHTML = '';
    }
    const div = document.createElement('div');
    div.innerHTML = this._entryHtml(entry);
    area.appendChild(div.firstElementChild);
    area.scrollTop = area.scrollHeight;
  },

  // ── 노트 자동저장 ──────────────────────────────────────────────────
  _scheduleNoteSave() {
    const st = document.getElementById('notes-status');
    if (st) st.textContent = '수정 중...';
    clearTimeout(this._notesTimer);
    this._notesTimer = setTimeout(async () => {
      const ta = document.getElementById('meeting-notes');
      if (!ta || !this._current) return;
      try {
        await API.put(`/api/meetings/${this._current.id}/notes`, { notes: ta.value });
        this._current.notes = ta.value;
        if (st) { st.textContent = '저장됨'; setTimeout(() => { if (st) st.textContent = ''; }, 2000); }
      } catch { if (st) st.textContent = '저장 실패'; }
    }, 1500);
  },

  // ── 음성 녹음 ──────────────────────────────────────────────────────
  _toggleRecording() {
    if (this._recording) this._stopRecording();
    else this._startRecording();
  },

  _startRecording() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { alert('Chrome 브라우저를 사용해 주세요. (음성 인식 미지원)'); return; }

    const rec = new SR();
    rec.lang = 'ko-KR';
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    this._speechRec = rec;
    this._recording = true;
    this._recStartTime = Date.now();

    // 경과 타이머
    clearInterval(this._recTimerInterval);
    this._recTimerInterval = setInterval(() => {
      const el = document.getElementById('rec-timer');
      if (!el) return;
      const s = Math.floor((Date.now() - this._recStartTime) / 1000);
      el.textContent = `${String(Math.floor(s/3600)).padStart(2,'0')}:${String(Math.floor((s%3600)/60)).padStart(2,'0')}:${String(s%60).padStart(2,'0')}`;
      el.style.color = '#dc2626';
    }, 1000);

    const btn = document.getElementById('btn-rec');
    if (btn) { btn.textContent = '⏹️ 녹음 중지'; btn.style.background = '#fef2f2'; btn.style.borderColor = '#fca5a5'; btn.style.color = '#dc2626'; }
    const st = document.getElementById('rec-state');
    if (st) st.textContent = '🔴 녹음 중';

    const myName = App.user?.name || '화자';

    rec.onresult = (e) => {
      // isFinal인 새 결과만 처리 (resultIndex 이후만, 중복 방지)
      let finalText = '';
      let interimText = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) finalText += e.results[i][0].transcript;
        else interimText = e.results[i][0].transcript;
      }
      // interim 미리보기
      const iw = document.getElementById('rec-interim-wrap');
      const ii = document.getElementById('rec-interim');
      if (interimText) {
        if (iw) iw.style.display = '';
        if (ii) ii.textContent = interimText;
      } else {
        if (iw) iw.style.display = 'none';
      }
      // 확정 텍스트 → 서버 저장
      if (finalText.trim()) {
        const text = finalText.trim();
        const now = new Date().toISOString().replace('T', ' ').slice(0, 19);
        this._appendEntryToView({ speaker_name: myName, text, recorded_at: now });
        API.post(`/api/meetings/${this._current.id}/transcript/entries`, { text, recorded_at: now }).catch(() => {});
      }
    };

    rec.onerror = (ev) => {
      if (ev.error === 'not-allowed') { this._stopRecording(); return; }
      // 그 외(네트워크, no-speech 등)는 onend에서 재시작
    };
    rec.onend = () => {
      if (!this._recording) return;
      const st = document.getElementById('rec-state');
      if (st) st.textContent = '🔄 재연결 중...';
      setTimeout(() => {
        if (!this._recording) return;
        try { rec.start(); if (st) st.textContent = '🔴 녹음 중'; } catch {}
      }, 500);
    };
    rec.start();
  },

  _stopRecording() {
    this._recording = false;
    clearInterval(this._recTimerInterval);
    if (this._speechRec) { try { this._speechRec.stop(); } catch {} this._speechRec = null; }
    const btn = document.getElementById('btn-rec');
    if (btn) { btn.textContent = '🎙️ 녹음 시작'; btn.style.background = '#f8fafc'; btn.style.borderColor = '#e2e8f0'; btn.style.color = '#475569'; }
    const st = document.getElementById('rec-state');
    if (st) st.textContent = '중지됨';
    const iw = document.getElementById('rec-interim-wrap');
    if (iw) iw.style.display = 'none';
  },

  // ── AI 안건 추출 ───────────────────────────────────────────────────
  async _extractAgendas() {
    const ta = document.getElementById('meeting-notes');
    if (!ta?.value.trim()) return Utils.showToast('노트를 먼저 입력하세요', 'error');
    // 저장 먼저
    clearTimeout(this._notesTimer);
    try { await API.put(`/api/meetings/${this._current.id}/notes`, { notes: ta.value }); } catch {}

    const btn = event?.target;
    if (btn) { btn.textContent = '분석 중...'; btn.disabled = true; }
    try {
      const r = await API.post(`/api/meetings/${this._current.id}/extract-agendas`, {});
      Utils.showToast(`안건 ${r.count}개가 추출됐습니다`);
      await this._renderDetail(this._current.id);
    } catch (e) {
      Utils.showToast('추출 실패: ' + e.message, 'error');
      if (btn) { btn.textContent = '✨ AI 안건 추출'; btn.disabled = false; }
    }
  },

  // ── 음성 녹취 AI 안건 추출 ────────────────────────────────────────
  async _extractAgendasFromTranscript() {
    const btn = document.getElementById('btn-extract-transcript');
    if (btn) { btn.textContent = '분석 중...'; btn.disabled = true; }
    try {
      const r = await API.post(`/api/meetings/${this._current.id}/extract-agendas-from-transcript`, {});
      Utils.showToast(`음성에서 안건 ${r.count}개가 추출됐습니다`);
      await this._renderDetail(this._current.id);
    } catch (e) {
      Utils.showToast('추출 실패: ' + e.message, 'error');
      if (btn) { btn.textContent = '✨ 음성에서 안건 추출'; btn.disabled = false; }
    }
  },

  // ── 안건 렌더링 ────────────────────────────────────────────────────
  _renderAgendas(agendas) {
    const list = document.getElementById('agenda-list');
    if (!list) return;
    if (!agendas.length) {
      list.innerHTML = '<div style="color:#94a3b8;font-size:12px;text-align:center;padding:16px 0">AI 안건 추출 또는 직접 추가</div>';
      return;
    }
    const sc = { discussing:'#2563eb', proposed:'#f59e0b', decided:'#16a34a', deferred:'#94a3b8' };
    const sl = { discussing:'논의중', proposed:'제안', decided:'결정', deferred:'보류' };
    const isAdmin = ['admin','superadmin'].includes(App.user?.role);
    // 담당자 목록: 참여자 + 회의 생성자, 없으면 전체 직원
    const m = this._current;
    let attendeeIds = [];
    try { attendeeIds = JSON.parse(m.attendee_ids || '[]').map(Number); } catch {}
    let pool = attendeeIds.length ? this._employees.filter(e => attendeeIds.includes(e.id)) : [...this._employees];
    // 회의 생성자 추가 (목록에 없으면)
    if (m.created_by && !pool.find(e => e.id == m.created_by)) {
      const creator = this._employees.find(e => e.id == m.created_by);
      if (creator) pool = [creator, ...pool];
    }
    // 담당자 체크박스 채우기
    const assigneeBox = document.getElementById('ag-bulk-assignees');
    if (assigneeBox) {
      assigneeBox.innerHTML = pool.map(e =>
        `<label style="display:flex;align-items:center;gap:5px;font-size:13px;cursor:pointer;white-space:nowrap">
          <input type="checkbox" class="ag-assignee-chk" value="${e.id}" style="accent-color:#2563eb;width:14px;height:14px">
          ${this._esc(e.name)}
        </label>`
      ).join('');
    }

    list.innerHTML = agendas.map((a, i) => `
      <div style="padding:9px 12px;border-bottom:1px solid #f1f5f9;display:flex;gap:8px;align-items:flex-start">
        <input type="checkbox" class="ag-chk" value="${a.id}"
          onchange="Meetings._onAgendaCheck()"
          style="margin-top:3px;width:15px;height:15px;cursor:pointer;accent-color:#2563eb;flex-shrink:0">
        <div style="flex:1;min-width:0">
          <div style="font-size:13px;font-weight:600;color:#1e293b">${this._esc(a.title)}</div>
          ${a.memo ? `<div style="font-size:11px;color:#64748b;margin-top:2px">${this._esc(a.memo)}</div>` : ''}
        </div>
        <div style="display:flex;gap:3px;align-items:center;flex-shrink:0">
          <span style="font-size:10px;padding:2px 6px;border-radius:9px;font-weight:600;color:${sc[a.status]};background:${sc[a.status]}18">${sl[a.status]||a.status}</span>
          ${isAdmin ? `<button onclick="Meetings._openEditAgenda(${JSON.stringify(a).replace(/"/g,'&quot;')})" style="color:#94a3b8;background:none;border:none;cursor:pointer;font-size:11px;padding:2px">✎</button>
          <button onclick="Meetings._deleteAgenda(${a.id})" style="color:#ef4444;background:none;border:none;cursor:pointer;font-size:11px;padding:2px">×</button>` : ''}
        </div>
      </div>`).join('');
  },

  // ── 업무 렌더링 ────────────────────────────────────────────────────
  _renderTasks(tasks) {
    const list = document.getElementById('task-list');
    if (!list) return;
    if (!tasks.length) {
      list.innerHTML = '<div style="color:#94a3b8;font-size:12px;text-align:center;padding:16px 0">배정된 업무가 없습니다</div>';
      return;
    }
    const sc = { pending:'#64748b', acknowledged:'#2563eb', in_progress:'#f59e0b', completed:'#16a34a', support_needed:'#ef4444', cancelled:'#94a3b8' };
    const sl = { pending:'대기', acknowledged:'확인됨', in_progress:'진행중', completed:'완료', support_needed:'지원요청', cancelled:'취소' };
    const isAdmin = ['admin','superadmin'].includes(App.user?.role);
    const today = new Date().toISOString().slice(0,10);
    list.innerHTML = tasks.map(t => {
      const isMine = t.assignee_id === App.user?.id;
      const isOverdue = t.due_date && !t.due_unset && t.due_date < today && !['completed','cancelled'].includes(t.status);
      const canAck = isMine && !t.assignee_acknowledged_at && !['cancelled','acknowledged','completed'].includes(t.status);
      const dueStr = t.due_unset || !t.due_date ? '기한 없음' : t.due_date;
      // 내 업무: 파란 왼쪽 테두리 + 연한 배경, 지연: 빨간 왼쪽 테두리
      const borderColor = isOverdue ? '#ef4444' : (isMine ? '#2563eb' : 'transparent');
      const bgColor = isOverdue ? '#fff5f5' : (isMine ? '#eff6ff' : 'transparent');
      return `
        <div style="padding:9px 10px;border-bottom:1px solid #f1f5f9;border-left:3px solid ${borderColor};background:${bgColor};border-radius:0 6px 6px 0;margin-bottom:2px">
          <div style="display:flex;align-items:center;gap:5px">
            ${isMine ? '<span style="font-size:10px;padding:1px 6px;border-radius:8px;background:#2563eb;color:#fff;font-weight:700">내 업무</span>' : ''}
            ${isOverdue ? '<span style="font-size:10px;padding:1px 6px;border-radius:8px;background:#ef4444;color:#fff;font-weight:700">지연</span>' : ''}
            <span style="font-size:13px;font-weight:600;color:#1e293b">${this._esc(t.title)}</span>
          </div>
          <div style="font-size:11px;color:#94a3b8;margin-top:3px">
            <b style="color:#475569">${this._esc(t.assignee_name||'미지정')}</b> · ${dueStr}
          </div>
          <div style="display:flex;gap:5px;align-items:center;margin-top:6px;flex-wrap:wrap">
            <span style="font-size:10px;padding:2px 7px;border-radius:9px;font-weight:600;color:${sc[t.status]||'#64748b'};background:${(sc[t.status]||'#64748b')}18">${sl[t.status]||t.status}</span>
            ${canAck ? `<button onclick="Meetings._acknowledgeTask(${t.id})" style="font-size:11px;padding:2px 8px;background:#2563eb;color:#fff;border:none;border-radius:5px;cursor:pointer">확인</button>` : ''}
            ${(isMine && !['cancelled','completed'].includes(t.status)) ? `<button onclick="Meetings._openReportTask(${t.id},'${t.status}')" style="font-size:11px;padding:2px 8px;background:#f1f5f9;color:#475569;border:1px solid #e2e8f0;border-radius:5px;cursor:pointer">보고</button>` : ''}
            ${isAdmin ? `<button onclick="Meetings._openEditTask(${t.id})" style="font-size:11px;color:#94a3b8;background:none;border:none;cursor:pointer">수정</button>` : ''}
          </div>
        </div>`;
    }).join('');
  },

  // ── 회의 등록 모달 ─────────────────────────────────────────────────
  _openCreateModal() {
    const empOpts = this._employees.map(e =>
      `<label style="display:flex;align-items:center;gap:8px;padding:5px 0;cursor:pointer">
        <input type="checkbox" class="att-chk" value="${e.id}"> ${this._esc(e.name)}
        ${e.department ? `<span style="font-size:11px;color:#94a3b8">${this._esc(e.department)}</span>` : ''}
      </label>`).join('');
    Utils.modal('새 회의 등록', `
      <div class="form-group"><label>회의 제목 *</label><input id="m-title" class="form-control" placeholder="회의 제목"></div>
      <div class="form-group"><label>유형</label>
        <select id="m-type" class="form-control">
          <option value="staff">전체회의</option><option value="executive">임원회의</option>
          <option value="team">팀회의</option><option value="etc">기타</option>
        </select></div>
      <div class="form-group"><label>예정 일시</label>
        <div style="display:flex;gap:6px;align-items:center">
          <input id="m-dt" type="datetime-local" class="form-control" style="flex:1">
          <button type="button" onclick="
            var v=document.getElementById('m-dt').value;
            if(!v){document.getElementById('m-dt').blur();return;}
            var d=new Date(v);
            var fmt=d.getFullYear()+'년 '+(d.getMonth()+1)+'월 '+d.getDate()+'일 '+String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0');
            document.getElementById('m-dt-display').textContent=fmt;
            document.getElementById('m-dt-display').style.display='';
            document.getElementById('m-dt').blur();
          " style="white-space:nowrap;padding:8px 14px;border-radius:7px;border:1px solid #2563eb;background:#2563eb;color:#fff;font-size:13px;font-weight:600;cursor:pointer;flex-shrink:0">확인</button>
        </div>
        <div id="m-dt-display" style="display:none;margin-top:5px;font-size:13px;color:#2563eb;font-weight:600;padding:4px 0"></div>
      </div>
      <div class="form-group"><label>기록자</label>
        <select id="m-recorder" class="form-control">
          <option value="">선택 안함</option>
          ${this._employees.map(e => `<option value="${e.id}">${this._esc(e.name)}</option>`).join('')}
        </select></div>
      <div class="form-group"><label>참여자</label>
        <div style="max-height:160px;overflow-y:auto;border:1px solid #e2e8f0;border-radius:7px;padding:8px 12px">
          ${empOpts || '<span style="color:#94a3b8;font-size:13px">직원이 없습니다</span>'}
        </div></div>
    `, async () => {
      // 값을 먼저 읽은 뒤 모달 닫기
      const title = document.getElementById('m-title')?.value.trim();
      const mType = document.getElementById('m-type')?.value;
      const mDt = document.getElementById('m-dt')?.value;
      const recorder = document.getElementById('m-recorder')?.value;
      const attendee_ids = [...document.querySelectorAll('.att-chk:checked')].map(c => parseInt(c.value));
      Utils.closeModal();
      if (!title) return Utils.showToast('회의 제목을 입력하세요', 'error');
      try {
        const r = await API.post('/api/meetings', {
          title, meeting_type: mType, scheduled_at: mDt || null, recorder_id: recorder || null, attendee_ids,
        });
        await this._renderDetail(r.id);
      } catch (e) { Utils.showToast('오류: ' + e.message, 'error'); }
    });
  },

  // ── 회의 수정 ──────────────────────────────────────────────────────
  _openEditModal() {
    const m = this._current;
    let attendeeIds = [];
    try { attendeeIds = JSON.parse(m.attendee_ids || '[]').map(Number); } catch {}
    const existingDate = (m.scheduled_at || '').slice(0, 10);
    const existingTime = (m.scheduled_at || '').slice(11, 16);
    const empOpts = this._employees.map(e =>
      `<label style="display:flex;align-items:center;gap:8px;padding:5px 0;cursor:pointer">
        <input type="checkbox" class="att-chk" value="${e.id}" ${attendeeIds.includes(e.id)?'checked':''}> ${this._esc(e.name)}
        ${e.department ? `<span style="font-size:11px;color:#94a3b8">${this._esc(e.department)}</span>` : ''}
      </label>`).join('');
    Utils.modal('회의 수정', `
      <div class="form-group"><label>회의 제목</label><input id="me-title" class="form-control" value="${this._esc(m.title)}"></div>
      <div class="form-group"><label>유형</label>
        <select id="me-type" class="form-control">
          ${['staff','executive','team','etc'].map(v => `<option value="${v}" ${m.meeting_type===v?'selected':''}>${{staff:'전체회의',executive:'임원회의',team:'팀회의',etc:'기타'}[v]}</option>`).join('')}
        </select></div>
      <div class="form-group"><label>예정 일시</label>
        <div style="display:flex;gap:6px;align-items:center">
          <input id="me-dt" type="datetime-local" class="form-control" style="flex:1" value="${existingDate && existingTime ? existingDate+'T'+existingTime : existingDate ? existingDate+'T00:00' : ''}">
          <button type="button" onclick="
            var v=document.getElementById('me-dt').value;
            if(!v){document.getElementById('me-dt').blur();return;}
            var d=new Date(v);
            var fmt=d.getFullYear()+'년 '+(d.getMonth()+1)+'월 '+d.getDate()+'일 '+String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0');
            document.getElementById('me-dt-display').textContent=fmt;
            document.getElementById('me-dt-display').style.display='';
            document.getElementById('me-dt').blur();
          " style="white-space:nowrap;padding:8px 14px;border-radius:7px;border:1px solid #2563eb;background:#2563eb;color:#fff;font-size:13px;font-weight:600;cursor:pointer;flex-shrink:0">확인</button>
        </div>
        <div id="me-dt-display" style="${existingDate ? '' : 'display:none;'}margin-top:5px;font-size:13px;color:#2563eb;font-weight:600;padding:4px 0">${existingDate && existingTime ? (() => { try { const d=new Date(existingDate+'T'+existingTime); return d.getFullYear()+'년 '+(d.getMonth()+1)+'월 '+d.getDate()+'일 '+String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0'); } catch { return ''; } })() : ''}</div>
      </div>
      <div class="form-group"><label>기록자</label>
        <select id="me-recorder" class="form-control">
          <option value="">선택 안함</option>
          ${this._employees.map(e => `<option value="${e.id}" ${e.id==m.recorder_id?'selected':''}>${this._esc(e.name)}</option>`).join('')}
        </select></div>
      <div class="form-group"><label>참여자</label>
        <div style="max-height:160px;overflow-y:auto;border:1px solid #e2e8f0;border-radius:7px;padding:8px 12px">
          ${empOpts}
        </div></div>
    `, async () => {
      const title = document.getElementById('me-title')?.value.trim();
      const mType = document.getElementById('me-type')?.value;
      const mDt = document.getElementById('me-dt')?.value;
      const recorder = document.getElementById('me-recorder')?.value;
      const attendee_ids = [...document.querySelectorAll('.att-chk:checked')].map(c => parseInt(c.value));
      Utils.closeModal();
      const scheduled_at = mDt || null;
      try {
        await API.put(`/api/meetings/${m.id}`, {
          title: title || m.title, meeting_type: mType, scheduled_at,
          status: m.status, attendee_ids, recorder_id: recorder || null,
          view_scope: JSON.parse(m.view_scope || '[]'),
        });
        await this._renderDetail(m.id);
      } catch (e) { Utils.showToast('오류: ' + e.message, 'error'); }
    });
  },

  async _setStatus(status) {
    const m = this._current;
    try {
      await API.put(`/api/meetings/${m.id}`, { ...m, status,
        attendee_ids: JSON.parse(m.attendee_ids||'[]'),
        view_scope: JSON.parse(m.view_scope||'[]') });
      m.status = status;
      await this._renderDetail(m.id);
    } catch (e) { Utils.showToast('오류: ' + e.message, 'error'); }
  },

  // ── 안건 추가/수정/삭제 ────────────────────────────────────────────
  _openAddAgenda() {
    Utils.modal('안건 추가', `
      <div class="form-group"><label>안건 제목 *</label><input id="ag-title" class="form-control" placeholder="안건 제목"></div>
      <div class="form-group"><label>메모</label><textarea id="ag-memo" class="form-control" rows="3"></textarea></div>
      <div class="form-group"><label>상태</label>
        <select id="ag-status" class="form-control">
          <option value="discussing">논의중</option><option value="proposed">제안</option>
          <option value="decided">결정</option><option value="deferred">보류</option>
        </select></div>
    `, async () => {
      Utils.closeModal();
      const title = document.getElementById('ag-title')?.value.trim();
      if (!title) return Utils.showToast('안건 제목을 입력하세요', 'error');
      try {
        await API.post(`/api/meetings/${this._current.id}/agendas`, {
          title, memo: document.getElementById('ag-memo').value,
          status: document.getElementById('ag-status').value,
          sort_order: (this._current.agendas||[]).length,
        });
        await this._renderDetail(this._current.id);
      } catch (e) { Utils.showToast('오류: ' + e.message, 'error'); }
    });
  },

  _openEditAgenda(a) {
    Utils.modal('안건 수정', `
      <div class="form-group"><label>안건 제목</label><input id="ag-title" class="form-control" value="${this._esc(a.title)}"></div>
      <div class="form-group"><label>메모</label><textarea id="ag-memo" class="form-control" rows="3">${this._esc(a.memo||'')}</textarea></div>
      <div class="form-group"><label>상태</label>
        <select id="ag-status" class="form-control">
          ${['discussing','proposed','decided','deferred'].map(v =>
            `<option value="${v}" ${a.status===v?'selected':''}>${{discussing:'논의중',proposed:'제안',decided:'결정',deferred:'보류'}[v]}</option>`
          ).join('')}
        </select></div>
    `, async () => {
      Utils.closeModal();
      try {
        await API.put(`/api/meetings/${this._current.id}/agendas/${a.id}`, {
          title: document.getElementById('ag-title').value.trim() || a.title,
          memo: document.getElementById('ag-memo').value,
          status: document.getElementById('ag-status').value,
          sort_order: a.sort_order,
        });
        await this._renderDetail(this._current.id);
      } catch (e) { Utils.showToast('오류: ' + e.message, 'error'); }
    });
  },

  async _deleteAgenda(id) {
    if (!confirm('안건을 삭제하시겠습니까?')) return;
    try { await API.delete(`/api/meetings/${this._current.id}/agendas/${id}`); await this._renderDetail(this._current.id); }
    catch (e) { Utils.showToast('오류: ' + e.message, 'error'); }
  },

  // ── 업무 추가/수정 ─────────────────────────────────────────────────
  _openAddTask() {
    const m = this._current;
    let attendeeIds = [];
    try { attendeeIds = JSON.parse(m.attendee_ids || '[]').map(Number); } catch {}
    // 참여자 우선, 없으면 전체 직원
    const pool = attendeeIds.length
      ? this._employees.filter(e => attendeeIds.includes(e.id))
      : this._employees;
    const empOpts = pool.map(e => `<option value="${e.id}">${this._esc(e.name)}</option>`).join('');
    const agendaOpts = (m.agendas||[]).map(a => `<option value="${a.id}">${this._esc(a.title)}</option>`).join('');
    Utils.modal('업무 추가', `
      <div class="form-group"><label>업무 제목 *</label><input id="t-title" class="form-control"></div>
      <div class="form-group"><label>연관 안건</label><select id="t-agenda" class="form-control"><option value="">없음</option>${agendaOpts}</select></div>
      <div class="form-group"><label>담당자</label><select id="t-assignee" class="form-control"><option value="">미지정</option>${empOpts}</select></div>
      <div class="form-group">
        <label style="display:flex;align-items:center;gap:8px">기한
          <label style="font-size:12px;font-weight:400;display:flex;align-items:center;gap:4px"><input type="checkbox" id="t-noDue" onchange="document.getElementById('t-due').disabled=this.checked"> 기한 없음</label></label>
        <input id="t-due" type="date" class="form-control">
      </div>
      <div class="form-group"><label>완료 기준</label><input id="t-criteria" class="form-control" placeholder="예: 거래처 확인 메일 수신"></div>
      <div class="form-group"><label>우선순위</label>
        <select id="t-priority" class="form-control"><option value="low">낮음</option><option value="normal" selected>보통</option><option value="high">높음</option></select></div>
    `, async () => {
      Utils.closeModal();
      const title = document.getElementById('t-title')?.value.trim();
      if (!title) return Utils.showToast('업무 제목을 입력하세요', 'error');
      const noDue = document.getElementById('t-noDue').checked;
      try {
        await API.post(`/api/meetings/${m.id}/tasks`, {
          title,
          agenda_id: document.getElementById('t-agenda').value || null,
          assignee_id: document.getElementById('t-assignee').value || null,
          due_date: noDue ? null : (document.getElementById('t-due').value || null),
          due_unset: noDue ? 1 : 0,
          completion_criteria: document.getElementById('t-criteria').value,
          priority: document.getElementById('t-priority').value,
        });
        await this._renderDetail(m.id);
      } catch (e) { Utils.showToast('오류: ' + e.message, 'error'); }
    });
  },

  // ── 안건 체크박스 / 일괄 배정 ────────────────────────────────────
  _onAgendaCheck() {
    const checked = document.querySelectorAll('.ag-chk:checked').length;
    const panel = document.getElementById('agenda-assign-panel');
    if (panel) panel.style.display = checked > 0 ? '' : 'none';
  },

  _clearAgendaChecks() {
    document.querySelectorAll('.ag-chk').forEach(c => c.checked = false);
    const panel = document.getElementById('agenda-assign-panel');
    if (panel) panel.style.display = 'none';
  },

  async _bulkAssignTasks() {
    const checkedIds = [...document.querySelectorAll('.ag-chk:checked')].map(c => parseInt(c.value));
    if (!checkedIds.length) return;
    const assigneeIds = [...document.querySelectorAll('.ag-assignee-chk:checked')].map(c => parseInt(c.value));
    const noDue = document.getElementById('ag-bulk-nodue')?.checked;
    const due = document.getElementById('ag-bulk-due')?.value;
    const criteria = document.getElementById('ag-bulk-criteria')?.value || '';
    const priority = document.getElementById('ag-bulk-priority')?.value || 'normal';
    const m = this._current;
    const agendas = m.agendas || [];
    // 안건 × 담당자 조합으로 각각 업무 생성 (담당자 없으면 미지정으로 1건)
    const targets = checkedIds.flatMap(agendaId => {
      const agenda = agendas.find(a => a.id === agendaId);
      const title = agenda?.title || '업무';
      if (assigneeIds.length === 0) return [{ agendaId, title, assigneeId: null }];
      return assigneeIds.map(aid => ({ agendaId, title, assigneeId: aid }));
    });
    try {
      await Promise.all(targets.map(t =>
        API.post(`/api/meetings/${m.id}/tasks`, {
          title: t.title,
          agenda_id: t.agendaId,
          assignee_id: t.assigneeId,
          due_date: noDue ? null : (due || null),
          due_unset: noDue ? 1 : 0,
          completion_criteria: criteria,
          priority,
        })
      ));
      this._clearAgendaChecks();
      await this._renderDetail(m.id);
      Utils.showToast(`${targets.length}개 업무가 배정됐습니다`);
    } catch (e) { Utils.showToast('오류: ' + e.message, 'error'); }
  },

  _openAddTaskFromAgenda(agendaId, agendaTitle) {
    const m = this._current;
    let attendeeIds = [];
    try { attendeeIds = JSON.parse(m.attendee_ids || '[]').map(Number); } catch {}
    const pool = attendeeIds.length ? this._employees.filter(e => attendeeIds.includes(e.id)) : this._employees;
    const empOpts = pool.map(e => `<option value="${e.id}">${this._esc(e.name)}</option>`).join('');
    Utils.modal(`업무 배정 — ${agendaTitle}`, `
      <div style="font-size:12px;color:#64748b;margin-bottom:12px;padding:8px 10px;background:#f8fafc;border-radius:6px">📋 ${this._esc(agendaTitle)}</div>
      <div class="form-group"><label>업무 제목 *</label><input id="ta-title" class="form-control" value="${this._esc(agendaTitle)}"></div>
      <div class="form-group"><label>담당자</label><select id="ta-assignee" class="form-control"><option value="">미지정</option>${empOpts}</select></div>
      <div class="form-group">
        <label style="display:flex;align-items:center;gap:8px">기한
          <label style="font-size:12px;font-weight:400;display:flex;align-items:center;gap:4px"><input type="checkbox" id="ta-noDue" onchange="document.getElementById('ta-due').disabled=this.checked"> 기한 없음</label></label>
        <input id="ta-due" type="date" class="form-control">
      </div>
      <div class="form-group"><label>완료 기준</label><input id="ta-criteria" class="form-control" placeholder="예: 거래처 확인 메일 수신"></div>
      <div class="form-group"><label>우선순위</label>
        <select id="ta-priority" class="form-control"><option value="low">낮음</option><option value="normal" selected>보통</option><option value="high">높음</option></select></div>
    `, async () => {
      const title = document.getElementById('ta-title')?.value.trim();
      const assignee = document.getElementById('ta-assignee')?.value;
      const noDue = document.getElementById('ta-noDue')?.checked;
      const due = document.getElementById('ta-due')?.value;
      const criteria = document.getElementById('ta-criteria')?.value;
      const priority = document.getElementById('ta-priority')?.value;
      Utils.closeModal();
      if (!title) return Utils.showToast('업무 제목을 입력하세요', 'error');
      try {
        await API.post(`/api/meetings/${m.id}/tasks`, {
          title, agenda_id: agendaId,
          assignee_id: assignee || null,
          due_date: noDue ? null : (due || null),
          due_unset: noDue ? 1 : 0,
          completion_criteria: criteria || '',
          priority: priority || 'normal',
        });
        await this._renderDetail(m.id);
        Utils.showToast('업무가 배정됐습니다');
      } catch (e) { Utils.showToast('오류: ' + e.message, 'error'); }
    });
  },

  async _openEditTask(taskId) {
    const m = this._current;
    const task = (m.tasks||[]).find(t => t.id === taskId);
    if (!task) return;
    let attendeeIds = [];
    try { attendeeIds = JSON.parse(m.attendee_ids || '[]').map(Number); } catch {}
    const pool = attendeeIds.length ? this._employees.filter(e => attendeeIds.includes(e.id)) : this._employees;
    const empOpts = pool.map(e => `<option value="${e.id}" ${e.id==task.assignee_id?'selected':''}>${this._esc(e.name)}</option>`).join('');
    const agendaOpts = (m.agendas||[]).map(a => `<option value="${a.id}" ${a.id==task.agenda_id?'selected':''}>${this._esc(a.title)}</option>`).join('');
    const statusOpts = ['pending','acknowledged','in_progress','completed','cancelled'].map(v =>
      `<option value="${v}" ${task.status===v?'selected':''}>${{pending:'대기',acknowledged:'확인됨',in_progress:'진행중',completed:'완료',cancelled:'취소'}[v]}</option>`
    ).join('');
    Utils.modal('업무 수정', `
      <div class="form-group"><label>업무 제목</label><input id="te-title" class="form-control" value="${this._esc(task.title)}"></div>
      <div class="form-group"><label>연관 안건</label><select id="te-agenda" class="form-control"><option value="">없음</option>${agendaOpts}</select></div>
      <div class="form-group"><label>담당자</label><select id="te-assignee" class="form-control"><option value="">미지정</option>${empOpts}</select></div>
      <div class="form-group">
        <label style="display:flex;align-items:center;gap:8px">기한
          <label style="font-size:12px;font-weight:400;display:flex;align-items:center;gap:4px"><input type="checkbox" id="te-noDue" ${task.due_unset?'checked':''} onchange="document.getElementById('te-due').disabled=this.checked"> 기한 없음</label></label>
        <input id="te-due" type="date" class="form-control" value="${task.due_date||''}" ${task.due_unset?'disabled':''}>
      </div>
      <div class="form-group"><label>완료 기준</label><input id="te-criteria" class="form-control" value="${this._esc(task.completion_criteria||'')}"></div>
      <div class="form-group"><label>우선순위</label>
        <select id="te-priority" class="form-control">${['low','normal','high'].map(v=>`<option value="${v}" ${task.priority===v?'selected':''}>${{low:'낮음',normal:'보통',high:'높음'}[v]}</option>`).join('')}</select></div>
      <div class="form-group"><label>상태</label><select id="te-status" class="form-control">${statusOpts}</select></div>
    `, async () => {
      Utils.closeModal();
      const noDue = document.getElementById('te-noDue').checked;
      try {
        await API.put(`/api/meetings/tasks/${taskId}`, {
          title: document.getElementById('te-title').value.trim() || task.title,
          agenda_id: document.getElementById('te-agenda').value || null,
          assignee_id: document.getElementById('te-assignee').value || null,
          due_date: noDue ? null : (document.getElementById('te-due').value || null),
          due_unset: noDue ? 1 : 0,
          completion_criteria: document.getElementById('te-criteria').value,
          priority: document.getElementById('te-priority').value,
          status: document.getElementById('te-status').value,
        });
        await this._renderDetail(m.id);
      } catch (e) { Utils.showToast('오류: ' + e.message, 'error'); }
    });
  },

  async _acknowledgeTask(taskId) {
    try { await API.post(`/api/meetings/tasks/${taskId}/acknowledge`, {}); await this._renderDetail(this._current.id); }
    catch (e) { Utils.showToast('오류: ' + e.message, 'error'); }
  },

  _openReportTask(taskId, currentStatus) {
    const statusOpts = ['in_progress','completed','support_needed'].map(v =>
      `<option value="${v}" ${currentStatus===v?'selected':''}>${{in_progress:'진행중',completed:'완료',support_needed:'지원요청'}[v]}</option>`
    ).join('');
    Utils.modal('상태 보고', `
      <div class="form-group"><label>상태</label><select id="rp-status" class="form-control">${statusOpts}</select></div>
      <div class="form-group"><label>코멘트</label><textarea id="rp-comment" class="form-control" rows="2" placeholder="선택 입력"></textarea></div>
    `, async () => {
      Utils.closeModal();
      try {
        await API.post(`/api/meetings/tasks/${taskId}/report`, {
          status: document.getElementById('rp-status').value,
          comment: document.getElementById('rp-comment').value,
        });
        await this._renderDetail(this._current.id);
      } catch (e) { Utils.showToast('오류: ' + e.message, 'error'); }
    });
  },

  _esc(str) {
    if (!str) return '';
    return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  },
};
