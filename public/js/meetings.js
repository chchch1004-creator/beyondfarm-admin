// meetings.js v20261130a
const Meetings = {
  _meetings: [],
  _current: null, // 열려있는 회의 상세
  _employees: [],

  async render(params = {}) {
    const content = document.getElementById('content');
    content.innerHTML = `<div id="meetings-wrap" style="max-width:960px;margin:0 auto;padding:16px"></div>`;
    // 직원 목록 미리 로드
    try { this._employees = (await API.get('/api/employees')).employees || []; } catch { this._employees = []; }

    if (params.meetingId) {
      await this._renderDetail(params.meetingId);
    } else {
      await this._renderList();
    }
  },

  // ── 목록 ───────────────────────────────────────────────────────────
  async _renderList() {
    const wrap = document.getElementById('meetings-wrap');
    try {
      this._meetings = await API.get('/api/meetings');
    } catch (e) {
      wrap.innerHTML = `<div class="empty-state">데이터를 불러오지 못했습니다: ${e.message}</div>`;
      return;
    }

    const isAdmin = ['admin','superadmin'].includes(App.user?.role);
    const addBtn = isAdmin ? `<button class="btn btn-primary btn-sm" onclick="Meetings._openCreateModal()" style="font-size:13px">+ 회의 등록</button>` : '';

    wrap.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px">
        <h2 style="font-size:18px;font-weight:700;color:#1e293b;margin:0">회의록</h2>
        ${addBtn}
      </div>
      <div id="meetings-list"></div>`;

    this._renderListItems();
  },

  _renderListItems() {
    const list = document.getElementById('meetings-list');
    if (!this._meetings.length) {
      list.innerHTML = '<div class="empty-state" style="padding:40px 0;text-align:center;color:#94a3b8">등록된 회의가 없습니다</div>';
      return;
    }

    const statusLabel = { preparing: '준비중', in_progress: '진행중', completed: '완료', cancelled: '취소' };
    const statusColor = { preparing: '#64748b', in_progress: '#2563eb', completed: '#16a34a', cancelled: '#dc2626' };
    const typeLabel = { staff: '전체회의', executive: '임원회의', team: '팀회의', etc: '기타' };

    list.innerHTML = this._meetings.map(m => {
      const badge = m.unacknowledged > 0
        ? `<span style="background:#ef4444;color:#fff;border-radius:9px;padding:1px 7px;font-size:11px;font-weight:700">${m.unacknowledged}</span>` : '';
      const dateStr = m.scheduled_at ? m.scheduled_at.slice(0,16).replace('T',' ') : '날짜 미정';
      return `
        <div onclick="Meetings._renderDetail(${m.id})"
          style="background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:16px;margin-bottom:10px;cursor:pointer;transition:box-shadow .15s"
          onmouseover="this.style.boxShadow='0 2px 12px rgba(0,0,0,.08)'" onmouseout="this.style.boxShadow=''">
          <div style="display:flex;justify-content:space-between;align-items:flex-start">
            <div>
              <span style="font-size:11px;color:#64748b;font-weight:600;text-transform:uppercase">${typeLabel[m.meeting_type]||''}</span>
              <div style="font-size:15px;font-weight:700;color:#1e293b;margin:4px 0">${this._esc(m.title)} ${badge}</div>
              <div style="font-size:12px;color:#94a3b8">${dateStr}</div>
            </div>
            <span style="font-size:11px;font-weight:700;color:${statusColor[m.status]||'#64748b'};background:${(statusColor[m.status]||'#64748b')}18;padding:3px 10px;border-radius:20px">${statusLabel[m.status]||m.status}</span>
          </div>
        </div>`;
    }).join('');
  },

  // ── 상세 / 진행 화면 ───────────────────────────────────────────────
  async _renderDetail(meetingId) {
    const wrap = document.getElementById('meetings-wrap');
    wrap.innerHTML = `<div style="text-align:center;padding:40px;color:#94a3b8">불러오는 중…</div>`;
    let m;
    try {
      m = await API.get(`/api/meetings/${meetingId}`);
    } catch (e) {
      wrap.innerHTML = `<div class="empty-state">데이터를 불러오지 못했습니다: ${e.message}</div>`;
      return;
    }
    this._current = m;
    this._buildDetailUI(m);
  },

  _buildDetailUI(m) {
    const wrap = document.getElementById('meetings-wrap');
    const isAdmin = ['admin','superadmin'].includes(App.user?.role);
    const statusLabel = { preparing: '준비중', in_progress: '진행중', completed: '완료', cancelled: '취소' };
    const typeLabel = { staff: '전체회의', executive: '임원회의', team: '팀회의', etc: '기타' };

    // 상태 버튼 (관리자만)
    const statusBtns = isAdmin ? `
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">
        ${['preparing','in_progress','completed'].map(s => `
          <button onclick="Meetings._setStatus('${s}')"
            style="font-size:11px;padding:4px 10px;border-radius:6px;border:1px solid ${m.status===s?'#2563eb':'#e2e8f0'};
                   background:${m.status===s?'#2563eb':'#f8fafc'};color:${m.status===s?'#fff':'#64748b'};cursor:pointer;font-weight:600">
            ${statusLabel[s]}</button>`).join('')}
      </div>` : '';

    wrap.innerHTML = `
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:16px">
        <button onclick="Meetings._renderList()" style="background:none;border:none;font-size:18px;cursor:pointer;color:#64748b;padding:4px">‹</button>
        <div style="flex:1">
          <div style="font-size:11px;color:#64748b;font-weight:600">${typeLabel[m.meeting_type]||''}  ·  ${m.scheduled_at?m.scheduled_at.slice(0,16).replace('T',' '):'날짜 미정'}</div>
          <h2 style="font-size:17px;font-weight:700;color:#1e293b;margin:2px 0">${this._esc(m.title)}</h2>
          ${statusBtns}
        </div>
        ${isAdmin ? `<button onclick="Meetings._openEditModal()" style="font-size:12px;padding:6px 12px;border:1px solid #e2e8f0;border-radius:7px;background:#f8fafc;cursor:pointer;color:#475569">수정</button>` : ''}
      </div>

      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px" id="detail-panels">
        <!-- 왼쪽: 안건 -->
        <div style="background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:16px;min-height:300px">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">
            <span style="font-size:14px;font-weight:700;color:#1e293b">📋 안건</span>
            ${isAdmin ? `<button onclick="Meetings._openAddAgenda()" style="font-size:11px;padding:4px 10px;border:1px solid #e2e8f0;border-radius:6px;background:#f8fafc;cursor:pointer;color:#475569">+ 안건 추가</button>` : ''}
          </div>
          <div id="agenda-list"></div>
        </div>

        <!-- 오른쪽: 업무 -->
        <div style="background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:16px;min-height:300px">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">
            <span style="font-size:14px;font-weight:700;color:#1e293b">✅ 배정 업무</span>
            ${isAdmin ? `<button onclick="Meetings._openAddTask()" style="font-size:11px;padding:4px 10px;border:1px solid #e2e8f0;border-radius:6px;background:#f8fafc;cursor:pointer;color:#475569">+ 업무 추가</button>` : ''}
          </div>
          <div id="task-list"></div>
        </div>
      </div>`;

    this._renderAgendas(m.agendas || []);
    this._renderTasks(m.tasks || []);

    // 모바일: 세로 레이아웃
    if (window.innerWidth < 640) {
      document.getElementById('detail-panels').style.gridTemplateColumns = '1fr';
    }
  },

  _renderAgendas(agendas) {
    const list = document.getElementById('agenda-list');
    if (!list) return;
    if (!agendas.length) {
      list.innerHTML = '<div style="color:#94a3b8;font-size:13px;text-align:center;padding:20px 0">안건이 없습니다</div>';
      return;
    }
    const statusColor = { discussing: '#2563eb', proposed: '#f59e0b', decided: '#16a34a', deferred: '#94a3b8' };
    const statusLabel = { discussing: '논의중', proposed: '제안', decided: '결정', deferred: '보류' };
    const isAdmin = ['admin','superadmin'].includes(App.user?.role);
    list.innerHTML = agendas.map((a, i) => `
      <div style="padding:10px 0;border-bottom:1px solid #f1f5f9;last-child:border-bottom:none" id="agenda-${a.id}">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px">
          <div style="display:flex;gap:8px;align-items:flex-start;flex:1">
            <span style="color:#94a3b8;font-size:12px;min-width:16px;padding-top:2px">${i+1}.</span>
            <div style="flex:1">
              <span style="font-size:13px;font-weight:600;color:#1e293b">${this._esc(a.title)}</span>
              ${a.memo ? `<div style="font-size:12px;color:#64748b;margin-top:4px;white-space:pre-wrap">${this._esc(a.memo)}</div>` : ''}
            </div>
          </div>
          <div style="display:flex;gap:4px;align-items:center;flex-shrink:0">
            <span style="font-size:10px;padding:2px 7px;border-radius:10px;font-weight:600;color:${statusColor[a.status]||'#64748b'};background:${(statusColor[a.status]||'#64748b')}18">${statusLabel[a.status]||a.status}</span>
            ${isAdmin ? `<button onclick="Meetings._openEditAgenda(${JSON.stringify(a).replace(/"/g,'&quot;')})" style="font-size:11px;color:#94a3b8;background:none;border:none;cursor:pointer;padding:2px">✎</button>
            <button onclick="Meetings._deleteAgenda(${a.id})" style="font-size:11px;color:#ef4444;background:none;border:none;cursor:pointer;padding:2px">×</button>` : ''}
          </div>
        </div>
      </div>`).join('');
  },

  _renderTasks(tasks) {
    const list = document.getElementById('task-list');
    if (!list) return;
    if (!tasks.length) {
      list.innerHTML = '<div style="color:#94a3b8;font-size:13px;text-align:center;padding:20px 0">배정된 업무가 없습니다</div>';
      return;
    }
    const statusColor = { pending: '#64748b', acknowledged: '#2563eb', in_progress: '#f59e0b', completed: '#16a34a', support_needed: '#ef4444', cancelled: '#94a3b8' };
    const statusLabel = { pending: '대기', acknowledged: '확인됨', in_progress: '진행중', completed: '완료', support_needed: '지원요청', cancelled: '취소' };
    const isAdmin = ['admin','superadmin'].includes(App.user?.role);
    list.innerHTML = tasks.map(t => {
      const isMine = t.assignee_id === App.user?.id;
      const canAck = isMine && !t.assignee_acknowledged_at && t.status !== 'cancelled';
      const dueStr = t.due_unset || !t.due_date ? '기한 없음' : t.due_date;
      return `
        <div style="padding:10px 0;border-bottom:1px solid #f1f5f9">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px">
            <div style="flex:1">
              <div style="font-size:13px;font-weight:600;color:#1e293b">${this._esc(t.title)}</div>
              <div style="font-size:11px;color:#94a3b8;margin-top:3px">
                담당: <b style="color:#475569">${this._esc(t.assignee_name||'미지정')}</b> · ${dueStr}
              </div>
              ${t.completion_criteria ? `<div style="font-size:11px;color:#64748b;margin-top:3px">완료기준: ${this._esc(t.completion_criteria)}</div>` : ''}
            </div>
            <div style="display:flex;flex-direction:column;align-items:flex-end;gap:4px;flex-shrink:0">
              <span style="font-size:10px;padding:2px 7px;border-radius:10px;font-weight:600;color:${statusColor[t.status]||'#64748b'};background:${(statusColor[t.status]||'#64748b')}18">${statusLabel[t.status]||t.status}</span>
              ${canAck ? `<button onclick="Meetings._acknowledgeTask(${t.id})" style="font-size:11px;padding:3px 8px;background:#2563eb;color:#fff;border:none;border-radius:5px;cursor:pointer">확인</button>` : ''}
              ${(isMine && t.status !== 'cancelled' && t.status !== 'completed') ? `<button onclick="Meetings._openReportTask(${t.id},'${t.status}')" style="font-size:11px;padding:3px 8px;background:#f1f5f9;color:#475569;border:1px solid #e2e8f0;border-radius:5px;cursor:pointer">상태보고</button>` : ''}
              ${isAdmin ? `<button onclick="Meetings._openEditTask(${t.id})" style="font-size:11px;color:#94a3b8;background:none;border:none;cursor:pointer;padding:2px 0">수정</button>` : ''}
            </div>
          </div>
        </div>`;
    }).join('');
  },

  // ── 회의 등록 ──────────────────────────────────────────────────────
  _openCreateModal() {
    const empOpts = this._employees.map(e => `<option value="${e.id}">${this._esc(e.name)}</option>`).join('');
    Utils.modal('새 회의 등록', `
      <div class="form-group"><label>회의 제목 *</label><input id="m-title" class="form-control" placeholder="회의 제목"></div>
      <div class="form-group"><label>유형</label>
        <select id="m-type" class="form-control">
          <option value="staff">전체회의</option>
          <option value="executive">임원회의</option>
          <option value="team">팀회의</option>
          <option value="etc">기타</option>
        </select></div>
      <div class="form-group"><label>예정 일시</label><input id="m-date" type="datetime-local" class="form-control"></div>
      <div class="form-group"><label>기록자</label><select id="m-recorder" class="form-control"><option value="">선택 안함</option>${empOpts}</select></div>
    `, async () => {
      const title = document.getElementById('m-title').value.trim();
      if (!title) return Utils.alert('회의 제목을 입력하세요');
      try {
        const r = await API.post('/api/meetings', {
          title,
          meeting_type: document.getElementById('m-type').value,
          scheduled_at: document.getElementById('m-date').value || null,
          recorder_id: document.getElementById('m-recorder').value || null,
        });
        await this._renderDetail(r.id);
      } catch (e) { Utils.alert('오류: ' + e.message); }
    });
  },

  // ── 회의 수정 ──────────────────────────────────────────────────────
  _openEditModal() {
    const m = this._current;
    const empOpts = this._employees.map(e => `<option value="${e.id}" ${e.id==m.recorder_id?'selected':''}>${this._esc(e.name)}</option>`).join('');
    Utils.modal('회의 수정', `
      <div class="form-group"><label>회의 제목</label><input id="me-title" class="form-control" value="${this._esc(m.title)}"></div>
      <div class="form-group"><label>유형</label>
        <select id="me-type" class="form-control">
          ${['staff','executive','team','etc'].map(v => `<option value="${v}" ${m.meeting_type===v?'selected':''}>${{staff:'전체회의',executive:'임원회의',team:'팀회의',etc:'기타'}[v]}</option>`).join('')}
        </select></div>
      <div class="form-group"><label>예정 일시</label><input id="me-date" type="datetime-local" class="form-control" value="${(m.scheduled_at||'').slice(0,16)}"></div>
      <div class="form-group"><label>기록자</label><select id="me-recorder" class="form-control"><option value="">선택 안함</option>${empOpts}</select></div>
    `, async () => {
      try {
        await API.put(`/api/meetings/${m.id}`, {
          title: document.getElementById('me-title').value.trim() || m.title,
          meeting_type: document.getElementById('me-type').value,
          scheduled_at: document.getElementById('me-date').value || null,
          status: m.status,
          attendee_ids: JSON.parse(m.attendee_ids||'[]'),
          recorder_id: document.getElementById('me-recorder').value || null,
          view_scope: JSON.parse(m.view_scope||'[]'),
        });
        await this._renderDetail(m.id);
      } catch (e) { Utils.alert('오류: ' + e.message); }
    });
  },

  async _setStatus(status) {
    const m = this._current;
    try {
      await API.put(`/api/meetings/${m.id}`, { ...m, status });
      await this._renderDetail(m.id);
    } catch (e) { Utils.alert('오류: ' + e.message); }
  },

  // ── 안건 추가/수정 ─────────────────────────────────────────────────
  _openAddAgenda() {
    Utils.modal('안건 추가', `
      <div class="form-group"><label>안건 제목 *</label><input id="ag-title" class="form-control" placeholder="안건 제목"></div>
      <div class="form-group"><label>메모</label><textarea id="ag-memo" class="form-control" rows="3" placeholder="회의 내용, 결정사항 등"></textarea></div>
      <div class="form-group"><label>상태</label>
        <select id="ag-status" class="form-control">
          <option value="discussing">논의중</option><option value="proposed">제안</option>
          <option value="decided">결정</option><option value="deferred">보류</option>
        </select></div>
    `, async () => {
      const title = document.getElementById('ag-title').value.trim();
      if (!title) return Utils.alert('안건 제목을 입력하세요');
      try {
        const agendas = this._current.agendas || [];
        await API.post(`/api/meetings/${this._current.id}/agendas`, {
          title, memo: document.getElementById('ag-memo').value,
          status: document.getElementById('ag-status').value,
          sort_order: agendas.length,
        });
        await this._renderDetail(this._current.id);
      } catch (e) { Utils.alert('오류: ' + e.message); }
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
      try {
        await API.put(`/api/meetings/${this._current.id}/agendas/${a.id}`, {
          title: document.getElementById('ag-title').value.trim() || a.title,
          memo: document.getElementById('ag-memo').value,
          status: document.getElementById('ag-status').value,
          sort_order: a.sort_order,
        });
        await this._renderDetail(this._current.id);
      } catch (e) { Utils.alert('오류: ' + e.message); }
    });
  },

  async _deleteAgenda(agendaId) {
    if (!confirm('안건을 삭제하시겠습니까?')) return;
    try {
      await API.delete(`/api/meetings/${this._current.id}/agendas/${agendaId}`);
      await this._renderDetail(this._current.id);
    } catch (e) { Utils.alert('오류: ' + e.message); }
  },

  // ── 업무 추가 ──────────────────────────────────────────────────────
  _openAddTask() {
    const m = this._current;
    const empOpts = this._employees.map(e => `<option value="${e.id}">${this._esc(e.name)}</option>`).join('');
    const agendaOpts = (m.agendas||[]).map(a => `<option value="${a.id}">${this._esc(a.title)}</option>`).join('');
    Utils.modal('업무 추가', `
      <div class="form-group"><label>업무 제목 *</label><input id="t-title" class="form-control" placeholder="업무 제목"></div>
      <div class="form-group"><label>연관 안건</label>
        <select id="t-agenda" class="form-control"><option value="">없음</option>${agendaOpts}</select></div>
      <div class="form-group"><label>담당자</label>
        <select id="t-assignee" class="form-control"><option value="">미지정</option>${empOpts}</select></div>
      <div class="form-group">
        <label style="display:flex;align-items:center;gap:8px">
          기한
          <label style="font-size:12px;font-weight:400;display:flex;align-items:center;gap:4px">
            <input type="checkbox" id="t-noDue" onchange="document.getElementById('t-due').disabled=this.checked"> 기한 없음
          </label>
        </label>
        <input id="t-due" type="date" class="form-control">
      </div>
      <div class="form-group"><label>완료 기준</label><input id="t-criteria" class="form-control" placeholder="예: 거래처 확인 메일 수신"></div>
      <div class="form-group"><label>우선순위</label>
        <select id="t-priority" class="form-control">
          <option value="low">낮음</option><option value="normal" selected>보통</option><option value="high">높음</option>
        </select></div>
      <div class="form-group"><label>설명</label><textarea id="t-desc" class="form-control" rows="2" placeholder="선택 입력"></textarea></div>
    `, async () => {
      const title = document.getElementById('t-title').value.trim();
      if (!title) return Utils.alert('업무 제목을 입력하세요');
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
          description: document.getElementById('t-desc').value,
        });
        await this._renderDetail(m.id);
      } catch (e) { Utils.alert('오류: ' + e.message); }
    });
  },

  // ── 업무 수정 ──────────────────────────────────────────────────────
  async _openEditTask(taskId) {
    const m = this._current;
    const task = (m.tasks||[]).find(t => t.id === taskId);
    if (!task) return;
    const empOpts = this._employees.map(e => `<option value="${e.id}" ${e.id==task.assignee_id?'selected':''}>${this._esc(e.name)}</option>`).join('');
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
          <label style="font-size:12px;font-weight:400;display:flex;align-items:center;gap:4px">
            <input type="checkbox" id="te-noDue" ${task.due_unset?'checked':''} onchange="document.getElementById('te-due').disabled=this.checked"> 기한 없음
          </label></label>
        <input id="te-due" type="date" class="form-control" value="${task.due_date||''}" ${task.due_unset?'disabled':''}>
      </div>
      <div class="form-group"><label>완료 기준</label><input id="te-criteria" class="form-control" value="${this._esc(task.completion_criteria||'')}"></div>
      <div class="form-group"><label>우선순위</label>
        <select id="te-priority" class="form-control">
          ${['low','normal','high'].map(v=>`<option value="${v}" ${task.priority===v?'selected':''}>${{low:'낮음',normal:'보통',high:'높음'}[v]}</option>`).join('')}
        </select></div>
      <div class="form-group"><label>상태</label><select id="te-status" class="form-control">${statusOpts}</select></div>
    `, async () => {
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
      } catch (e) { Utils.alert('오류: ' + e.message); }
    });
  },

  // ── 업무 확인 ──────────────────────────────────────────────────────
  async _acknowledgeTask(taskId) {
    try {
      await API.post(`/api/meetings/tasks/${taskId}/acknowledge`, {});
      await this._renderDetail(this._current.id);
    } catch (e) { Utils.alert('오류: ' + e.message); }
  },

  // ── 상태 보고 ──────────────────────────────────────────────────────
  _openReportTask(taskId, currentStatus) {
    const statusOpts = ['in_progress','completed','support_needed'].map(v =>
      `<option value="${v}" ${currentStatus===v?'selected':''}>${{in_progress:'진행중',completed:'완료',support_needed:'지원요청'}[v]}</option>`
    ).join('');
    Utils.modal('상태 보고', `
      <div class="form-group"><label>상태</label><select id="rp-status" class="form-control">${statusOpts}</select></div>
      <div class="form-group"><label>코멘트</label><textarea id="rp-comment" class="form-control" rows="2" placeholder="선택 입력"></textarea></div>
    `, async () => {
      try {
        await API.post(`/api/meetings/tasks/${taskId}/report`, {
          status: document.getElementById('rp-status').value,
          comment: document.getElementById('rp-comment').value,
        });
        await this._renderDetail(this._current.id);
      } catch (e) { Utils.alert('오류: ' + e.message); }
    });
  },

  _esc(str) {
    if (!str) return '';
    return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  },
};
