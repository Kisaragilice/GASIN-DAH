/* =========================================================
   Rumah Tumbuh AI — app.js
   Integrasi frontend ↔ backend: auth, dashboard, proyek,
   wizard, analisis 4 agen, budget, timeline, approval, notifikasi.
   ========================================================= */
(function (global) {
  'use strict';

  const RT = global.RT;
  const api = global.RTAPI;
  const gsap = global.gsap;
  const reduced = RT.prefersReducedMotion();
  const { qs, qsa, toast, animateNumber, formatNumber } = RT;

  const el = (id) => document.getElementById(id);

  /* ------------------------------ Routing ------------------------------ */

  // State untuk routing
  const router = {
    current: 'dashboard',
    pages: {
      dashboard: 'pages/dashboard.html',
      projects: 'pages/projects.html',
      agents: 'pages/agents.html',
      planning: 'pages/planning.html',
      budget: 'pages/budget.html',
      timeline: 'pages/timeline.html',
      settings: 'pages/settings.html'
    },
    
    // Navigasi SPA tanpa reload
    navigate: function(page) {
      const normalized = (page || '').toLowerCase().trim();
      
      // Update URL dengan hash
      document.querySelector('html').setAttribute('lang', 'id');
      
      // Set halaman aktif
      this.current = normalized || 'dashboard';
      
      // Update navigation state
      const navItems = document.querySelectorAll('.nav-item');
      navItems.forEach(item => {
        const href = item.getAttribute('href');
        const activeClass = href === '#' + this.current ? 'active' : '';
        item.className = 'nav-item ' + activeClass;
      });
      
      // Update breadcrumb
      const crumb = document.querySelector('.crumb');
      if (crumb) {
        crumb.innerHTML = `
          <span>Workspace</span>
          <svg class="icon"><use href="#i-chev-right"/></svg>
          <strong>${this.getPageTitle()}</strong>
        `;
      }
      
      // Scroll to top
      window.scrollTo({ top: 0, behavior: 'smooth' });
      
      // Trigger page change event
      window.dispatchEvent(new CustomEvent('pageChange', { 
        detail: { page: this.current } 
      }));
    },
    
    // Get title untuk breadcrumb
    getPageTitle: function() {
      const titles = {
        dashboard: 'Dashboard',
        projects: 'Proyek',
        agents: 'AI Agents',
        planning: 'Perencanaan',
        budget: 'Budget & RAB',
        timeline: 'Timeline',
        settings: 'Pengaturan'
      };
      return titles[this.current] || 'Workspace';
    },
    
    // Handle hash changes
    handleHashChange: function() {
      const hash = window.location.hash.slice(1) || 'dashboard';
      this.navigate(hash);
    },
    
    // Listen to hash changes
    init: function() {
      window.addEventListener('hashchange', this.handleHashChange);
      // Handle initial hash
      this.handleHashChange();
    }
  };

  // Expose router globally
  window.RTRouter = router;

  const AGENT_META = [
    { name: 'house_planning', label: 'House Planning Agent', desc: 'Zonasi & tata ruang', icon: '#i-plan', color: 'green' },
    { name: 'cost_estimation', label: 'Cost Estimation Agent', desc: 'Material & RAB', icon: '#i-receipt', color: 'blue' },
    { name: 'budget_optimization', label: 'Budget Optimization', desc: 'Efisiensi anggaran', icon: '#i-wallet', color: 'amber' },
    { name: 'quality_assurance', label: 'Quality Assurance', desc: 'Kepatuhan & laporan', icon: '#i-check-circle', color: 'navy' },
  ];

  const STATUS = {
    draft: { label: 'Draft', pill: '' },
    in_analysis: { label: 'Menganalisis', pill: 'pill-warn' },
    waiting_approval: { label: 'Menunggu approval', pill: 'pill-warn' },
    in_progress: { label: 'Konstruksi', pill: 'pill-ok' },
    completed: { label: 'Selesai', pill: 'pill-ok' },
    failed: { label: 'Gagal', pill: 'pill-warn' },
    approved: { label: 'Disetujui', pill: 'pill-ok' },
    changes_requested: { label: 'Perlu revisi', pill: 'pill-warn' },
    archived: { label: 'Arsip', pill: '' },
  };

  const budgetColors = { struktur: 's1', finishing: 's2', atap: 's3', mep: 's4', kontingensi: 's5' };
  const budgetLabels = { struktur: 'Struktur', finishing: 'Finishing', atap: 'Atap', mep: 'MEP', kontingensi: 'Kontingensi' };

  const state = {
    user: null,
    projects: [],
    dashboard: null,
    notifications: [],
    selectedId: null,
    project: null,
    analysis: null,
    approvals: [],
    approvalIndex: 0,
    busy: false,
    filter: 'all',
    search: '',
    authTab: 'login',
    wizardStep: 0,
    pollTimer: null,
  };

  /* ------------------------------ Helpers ------------------------------ */

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    })[ch]);
  }

  function money(value) {
    return `Rp${Math.round(Number(value) || 0).toLocaleString('id-ID')}`;
  }

  function moneyShort(value) {
    const num = Number(value) || 0;
    if (num >= 1e9) return `Rp${formatNumber(num / 1e9, 1)} M`;
    if (num >= 1e6) return `Rp${formatNumber(num / 1e6, num >= 1e8 ? 0 : 1)} jt`;
    if (num >= 1e3) return `Rp${formatNumber(num / 1e3, 0)} rb`;
    return `Rp${formatNumber(num, 0)}`;
  }

  function areaOf(project) {
    const land = (project && project.land_info) || {};
    const area = Number(land.area) || (Number(land.length) * Number(land.width)) || 0;
    return area > 0 ? `${formatNumber(area, 0)} m²` : '';
  }

  function initials(name) {
    const parts = String(name || '?').trim().split(/\s+/).slice(0, 2);
    return parts.map((part) => part[0] || '').join('').toUpperCase() || '?';
  }

  function parseDate(value) {
    if (!value) return null;
    const text = String(value);
    const date = new Date(text.includes('T') ? text : `${text.replace(' ', 'T')}Z`);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  function relativeTime(value) {
    const date = parseDate(value);
    if (!date) return '';
    const diff = Math.max(0, Date.now() - date.getTime()) / 1000;
    if (diff < 60) return 'baru saja';
    if (diff < 3600) return `${Math.floor(diff / 60)} menit lalu`;
    if (diff < 86400) return `${Math.floor(diff / 3600)} jam lalu`;
    if (diff < 604800) return `${Math.floor(diff / 86400)} hari lalu`;
    return date.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
  }

  function shortDate(value) {
    const date = parseDate(value);
    if (!date) return '—';
    return date.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
  }

  function pill(status) {
    const meta = STATUS[status] || { label: status || '—', pill: '' };
    return `<span class="pill ${meta.pill}">${esc(meta.label)}</span>`;
  }

  function setText(id, text) {
    const node = el(id);
    if (node) node.textContent = text;
  }

  function setHTML(id, html) {
    const node = el(id);
    if (node) node.innerHTML = html;
  }

  function stopPolling() {
    if (state.pollTimer) {
      clearTimeout(state.pollTimer);
      state.pollTimer = null;
    }
  }

  /* ------------------------------ Modals ------------------------------ */

  function openModal(modal) {
    if (!modal || !modal.hidden) return;
    modal.hidden = false;
    document.body.style.overflow = 'hidden';
    if (!gsap || reduced) return;
    const card = qs('.modal-card', modal);
    const backdrop = qs('.modal-backdrop', modal);
    if (backdrop) gsap.fromTo(backdrop, { opacity: 0 }, { opacity: 1, duration: 0.25 });
    if (card) {
      gsap.fromTo(card, { opacity: 0, y: 22, scale: 0.97 }, {
        opacity: 1, y: 0, scale: 1, duration: 0.32, ease: 'back.out(1.4)',
      });
    }
  }

  function closeModal(modal) {
    if (!modal || modal.hidden) return;
    document.body.style.overflow = '';
    if (!gsap || reduced) { modal.hidden = true; return; }
    const card = qs('.modal-card', modal);
    const backdrop = qs('.modal-backdrop', modal);
    if (card) gsap.to(card, { opacity: 0, y: 14, scale: 0.98, duration: 0.18, onComplete: () => { modal.hidden = true; } });
    if (backdrop) gsap.to(backdrop, { opacity: 0, duration: 0.18 });
    setTimeout(() => { modal.hidden = true; }, 260);
  }

  /* ------------------------------ Auth ------------------------------ */

  function setAuthTab(tab) {
    state.authTab = tab;
    qsa('[data-auth-tab]').forEach((button) => button.classList.toggle('active', button.dataset.authTab === tab));
    qsa('[data-register-only]').forEach((node) => { node.hidden = tab !== 'register'; });
    setText('auth-submit', tab === 'register' ? 'Buat akun' : 'Masuk');
    setText('auth-error', '');
  }

  function openAuth(tab = 'login') {
    setAuthTab(tab);
    openModal(el('auth-modal'));
    if (el('auth-email')) setTimeout(() => el('auth-email').focus(), 150);
  }

  function closeAuth() {
    if (!api.getToken()) return; // wajib login untuk memakai dashboard
    closeModal(el('auth-modal'));
  }

  function setAuthError(message) {
    const node = el('auth-error');
    if (!node) return;
    node.textContent = message || '';
    node.classList.toggle('show', Boolean(message));
  }

  async function handleAuth(event) {
    event.preventDefault();
    const submit = el('auth-submit');
    const mode = state.authTab;
    const email = (el('auth-email').value || '').trim();
    const password = el('auth-password').value || '';

    if (!email || !password) { setAuthError('Email dan kata sandi wajib diisi.'); return; }

    let payload;
    if (mode === 'register') {
      const name = (el('auth-name').value || '').trim();
      if (name.length < 2) { setAuthError('Nama minimal 2 karakter.'); return; }
      payload = {
        name,
        email,
        password,
        institution: (el('auth-institution').value || '').trim() || undefined,
        level: el('auth-level').value,
      };
    }

    submit.disabled = true;
    const original = submit.textContent;
    submit.textContent = mode === 'register' ? 'Mendaftarkan…' : 'Masuk…';
    setAuthError('');

    try {
      const data = mode === 'register'
        ? await api.register(payload)
        : await api.login(email, password);
      api.setSession(data);
      state.user = data.user;
      closeModal(el('auth-modal'));
      toast(mode === 'register' ? 'Akun dibuat. Selamat datang!' : `Halo, ${data.user.name}.`, 'success');
      await loadDashboard();
    } catch (error) {
      setAuthError(error.message);
    } finally {
      submit.disabled = false;
      submit.textContent = original;
    }
  }

  async function useDemo() {
    el('auth-email').value = 'demo@rumahtumbuh.ai';
    el('auth-password').value = 'demo123';
    setAuthTab('login');
    await handleAuth(new Event('submit'));
  }

  function logout() {
    stopPolling();
    api.clearSession();
    state.user = null;
    state.dashboard = null;
    state.projects = [];
    state.analysis = null;
    state.project = null;
    state.selectedId = null;
    state.notifications = [];
    renderSignedOut();
    openAuth();
    toast('Kamu telah keluar.', 'info');
  }

  function renderUser() {
    const user = state.user;
    if (!user) {
      setText('user-avatar', '?');
      setText('user-name', 'Belum masuk');
      setText('user-role', 'Klik untuk login');
      return;
    }
    setText('user-avatar', initials(user.name));
    setText('user-name', user.name);
    setText('user-role', [user.level, user.institution].filter(Boolean).join(' · ') || 'Pengguna');
  }

  /* ------------------------------ Stats & feed ------------------------------ */

  function renderStats() {
    const dash = state.dashboard || {};
    animateNumber(el('stat-projects'), Number(dash.projects) || 0, { decimals: 0 });
    setText('stat-budget', moneyShort(dash.total_budget));
    setText('stat-progress', `${formatNumber(Number(dash.avg_progress) || 0, 0)}%`);
    animateNumber(el('stat-analyses'), Number(dash.analyses) || 0, { decimals: 0 });

    setHTML('stat-projects-trend', `<svg class="icon"><use href="#i-folder"/></svg> ${dash.projects || 0} proyek`);
    setText('stat-budget-trend', `${dash.analyses || 0} analisis AI`);
    setHTML('stat-progress-trend', `<svg class="icon"><use href="#i-arrow-up"/></svg> ${dash.pending_approvals || 0} approval`);
    setText('stat-analyses-trend', dash.pending_approvals ? `${dash.pending_approvals} menunggu approval` : 'Semua bersih');

    const quota = Math.min(100, Math.round(((Number(dash.analyses) || 0) / 12) * 100));
    setText('quota-text', `${dash.analyses || 0} analisis tersimpan · ${dash.pending_approvals || 0} approval`);
    const fill = el('quota-fill');
    if (fill) fill.style.width = `${quota}%`;
  }

  function renderFeed() {
    const items = state.notifications || [];
    if (!items.length) {
      setHTML('feed-list', '<li class="empty-note">Belum ada aktivitas. Jalankan analisis pertamamu.</li>');
      return;
    }

    setHTML('feed-list', items.slice(0, 6).map((item) => {
      const title = String(item.title || '');
      let icon = '#i-sparkles'; let color = 'navy';
      if (/approval|revisi/i.test(title)) { icon = '#i-alert'; color = 'amber'; }
      else if (/selesai|disetujui/i.test(title)) { icon = '#i-check'; color = 'green'; }
      else if (/analisis|agen/i.test(title)) { icon = '#i-bot'; color = 'blue'; }
      return `<li>
        <span class="feed-icon ${color}"><svg class="icon"><use href="${icon}"/></svg></span>
        <div><strong>${esc(title)}</strong><p>${esc(item.message || '')}</p><small>${relativeTime(item.created_at)}</small></div>
      </li>`;
    }).join(''));
  }

  /* ------------------------------ Projects ------------------------------ */

  function visibleProjects() {
    const query = state.search.toLowerCase();
    return state.projects.filter((project) => {
      if (state.filter !== 'all') {
        const statusMatch = state.filter === 'active'
          ? ['in_analysis', 'waiting_approval', 'in_progress', 'approved'].includes(project.status)
          : project.status === state.filter;
        if (!statusMatch) return false;
      }
      if (!query) return true;
      return `${project.name} ${project.location || ''}`.toLowerCase().includes(query);
    });
  }

  function renderProjects() {
    const grid = el('project-grid');
    if (!grid) return;
    const projects = visibleProjects();

    setText('projects-sub', state.projects.length
      ? `${state.projects.length} proyek · ${state.dashboard?.pending_approvals || 0} approval menunggu`
      : 'Belum ada proyek. Mulai dari wizard di bawah.');

    if (!projects.length) {
      grid.innerHTML = `<p class="empty-note">${state.projects.length ? 'Tidak ada proyek yang cocok dengan filter.' : 'Belum ada proyek. Buat proyek pertamamu lewat wizard.'}</p>
        <button class="card project project-new" type="button" data-scroll-to="wizard">
          <span class="project-new-icon"><svg class="icon"><use href="#i-plus"/></svg></span>
          <strong>Buat proyek baru</strong>
          <p>Mulai dari data lahan dan kebutuhan ruang.</p>
        </button>`;
      bindScrollButtons(grid);
      return;
    }

    grid.innerHTML = projects.map((project, index) => {
      const area = areaOf(project);
      const hasAnalysis = Boolean(project.latest_analysis_id);
      const selected = project.id === state.selectedId ? ' selected' : '';
      return `<article class="card project${selected}" data-project-id="${project.id}">
        <div class="project-cover cover-${(index % 3) + 1}" aria-hidden="true"><span class="cover-plan"></span></div>
        <div class="project-body">
          <div class="project-top">${pill(project.status)}<span class="project-budget">${moneyShort(project.budget_limit)}</span></div>
          <h3>${esc(project.name)}</h3>
          <p class="project-meta"><svg class="icon"><use href="#i-pin"/></svg> ${esc(project.location || 'Lokasi belum diisi')}${area ? ` · ${area}` : ''}</p>
          <div class="meter"><span style="width:${Number(project.progress) || 0}%"></span></div>
          <div class="project-foot">
            <span>${Number(project.progress) || 0}% selesai</span>
            <button class="link-btn" type="button" data-project-action="${hasAnalysis ? 'detail' : 'analyze'}" data-project-id="${project.id}">
              ${hasAnalysis ? 'Detail' : 'Analisis'} <svg class="icon"><use href="#i-arrow-right"/></svg>
            </button>
          </div>
        </div>
      </article>`;
    }).join('') + `<button class="card project project-new" type="button" data-scroll-to="wizard">
        <span class="project-new-icon"><svg class="icon"><use href="#i-plus"/></svg></span>
        <strong>Buat proyek baru</strong>
        <p>Mulai dari data lahan dan kebutuhan ruang.</p>
      </button>`;

    bindScrollButtons(grid);
  }

  function bindScrollButtons(scope = document) {
    qsa('[data-scroll-to]', scope).forEach((button) => {
      button.addEventListener('click', () => {
        const target = document.getElementById(button.dataset.scrollTo);
        if (target) target.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
      });
    });
  }

  /* ------------------------------ Selection & rendering ------------------------------ */

  async function selectProject(id, options = {}) {
    const projectId = Number(id);
    if (!projectId) return;

    state.selectedId = projectId;
    try {
      const [project, analysis] = await Promise.all([
        api.getProject(projectId),
        api.getAnalysis(projectId).catch((error) => {
          if (error.status === 404) return null;
          throw error;
        }),
      ]);
      state.project = project;
      state.analysis = analysis;
      renderAgents();
      renderTimeline();
      renderBudget();
      renderProjects();
      updateApprovalBadge();

      const crumb = qs('.crumb strong');
      if (crumb) crumb.textContent = project.name;

      if (!options.silent) {
        const target = document.getElementById('agents');
        if (target) target.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
      }
    } catch (error) {
      toast(error.message, 'warn');
    }
  }

  function renderSignedOut() {
    state.dashboard = null;
    state.projects = [];
    renderUser();
    renderStats();
    setText('projects-sub', 'Masuk untuk melihat proyekmu.');
    setHTML('project-grid', `<p class="empty-note">Masuk untuk melihat proyek. Gunakan akun demo: demo@rumahtumbuh.ai / demo123.</p>
      <button class="card project project-new" type="button" id="signed-out-login">
        <span class="project-new-icon"><svg class="icon"><use href="#i-user"/></svg></span>
        <strong>Masuk sekarang</strong>
        <p>Dashboard terhubung ke backend dan agen AI.</p>
      </button>`);
    const loginButton = el('signed-out-login');
    if (loginButton) loginButton.addEventListener('click', () => openAuth());

    setHTML('agent-list', AGENT_META.map((agent) => agentShell(agent, null)).join(''));
    setText('agents-sub', 'Masuk untuk melihat eksekusi agen');
    setText('agent-log-text', 'Dashboard membutuhkan sesi login.');
    setHTML('timeline-list', '<li class="empty-note">Belum ada timeline.</li>');
    setText('timeline-sub', 'Belum ada proyek dipilih');
    setText('timeline-pill', '—');
    setHTML('budget-stack', '');
    setHTML('budget-legend', '');
    setText('budget-sub', 'Belum ada RAB');
    setText('budget-spent', 'Rp0');
    setText('budget-pill', '—');
    setText('insight-title', 'Belum ada insight');
    setText('insight-text', 'Jalankan analisis untuk melihat potensi penghematan.');
    setHTML('feed-list', '<li class="empty-note">Masuk untuk melihat aktivitas.</li>');
  }

  /* ------------------------------ Agents ------------------------------ */

  function agentShell(agent, execution) {
    const status = execution?.status || 'idle';
    const progress = status === 'completed' ? 100 : Number(execution?.progress) || 0;
    const stateClass = status === 'running' ? 'run' : (status === 'failed' || status === 'waiting') ? 'wait' : '';
    const mode = execution?.mode === 'llm'
      ? '<span class="mode-badge llm">LLM</span>'
      : execution ? '<span class="mode-badge det">Tool deterministik</span>' : '';
    const tools = execution?._toolCount ?? 0;
    return `<li class="agent" data-agent="${agent.name}">
      <span class="agent-icon ${agent.color}"><svg class="icon"><use href="${agent.icon}"/></svg></span>
      <div class="agent-body">
        <div class="agent-line"><strong>${agent.label}</strong><span class="agent-state ${stateClass}"></span></div>
        <p>${agent.desc}${mode ? ` ${mode}` : ''}${tools ? ` · ${tools} tool` : ''}</p>
        <div class="meter small"><span style="width:${progress}%"></span></div>
      </div>
      <span class="agent-pct">${progress}%</span>
    </li>`;
  }

  function renderAgents() {
    const analysis = state.analysis;
    const executions = analysis?.agents || [];
    const project = state.project;

    setText('agents-sub', project ? `Eksekusi untuk ${project.name}` : 'Orkestrasi 4 agen spesialis');

    const pillNode = el('agents-pill');
    if (pillNode) {
      const running = analysis && ['queued', 'running'].includes(analysis.status);
      pillNode.className = `pill ${running ? 'pill-warn' : 'pill-live'}`;
      pillNode.innerHTML = `<span class="dot"></span> ${running ? 'Bekerja…' : analysis ? (analysis.status === 'waiting_approval' ? 'Menunggu approval' : 'Selesai') : 'Live'}`;
    }

    if (!analysis) {
      setHTML('agent-list', AGENT_META.map((agent) => agentShell(agent, null)).join(''));
      setText('agent-log-text', project
        ? 'Proyek ini belum dianalisis. Klik “Analisis” pada kartu proyek.'
        : 'Pilih proyek lalu jalankan analisis untuk melihat tool calling.');
      return;
    }

    const toolCalls = analysis.tool_calls || [];
    setHTML('agent-list', AGENT_META.map((agent) => {
      const execution = executions.find((item) => item.agent_name === agent.name);
      if (!execution) return agentShell(agent, null);
      const enriched = {
        ...execution,
        _toolCount: toolCalls.filter((call) => call.execution_id === execution.id).length,
      };
      return agentShell(agent, enriched);
    }).join(''));

    const latestCall = toolCalls[toolCalls.length - 1];
    if (latestCall) {
      setText('agent-log-text', `${latestCall.agent_name}: ${latestCall.tool_name}() → ${latestCall.status} · ${latestCall.duration_ms}ms`);
    } else if (analysis.summary) {
      setText('agent-log-text', analysis.summary);
    }
  }

  /* ------------------------------ Timeline ------------------------------ */

  function renderTimeline() {
    const timeline = state.analysis?.timeline;
    setText('timeline-sub', state.project?.name || 'Belum ada proyek dipilih');

    if (!timeline || !Array.isArray(timeline.phases)) {
      setHTML('timeline-list', '<li class="empty-note">Belum ada timeline. Jalankan analisis untuk membuat jadwal konstruksi.</li>');
      setText('timeline-pill', '—');
      return;
    }

    setText('timeline-pill', `${Number(timeline.progress) || 0}% selesai`);

    setHTML('timeline-list', timeline.phases.map((phase) => {
      const cls = phase.status === 'completed' ? 'done' : phase.status === 'active' ? 'active' : '';
      const doneTasks = (phase.tasks || []).filter((task) => task.done).length;
      const totalTasks = (phase.tasks || []).length;
      const label = phase.status === 'completed' ? 'selesai'
        : phase.status === 'active' ? `berjalan · ${phase.progress}%`
          : `${shortDate(phase.start_date)} – ${shortDate(phase.end_date)}`;
      return `<li class="tl ${cls}" data-tl>
        <span class="tl-node">${phase.status === 'completed' ? '<svg class="icon"><use href="#i-check"/></svg>' : ''}</span>
        <div class="tl-body">
          <div class="tl-line"><strong>${esc(phase.name)}</strong><span>${esc(label)}</span></div>
          <p>${totalTasks ? `${doneTasks}/${totalTasks} tugas · ${phase.duration_weeks} minggu` : `${phase.duration_weeks} minggu`}</p>
          ${phase.status === 'active' ? `<div class="meter small"><span style="width:${Number(phase.progress) || 0}%"></span></div>` : ''}
        </div>
      </li>`;
    }).join(''));
  }

  /* ------------------------------ Budget ------------------------------ */

  function renderBudget() {
    const rab = state.analysis?.rab_estimate;
    const optimization = state.analysis?.optimization;
    const limit = Number(state.project?.budget_limit) || 0;

    if (!rab) {
      setText('budget-sub', state.project ? `Belum ada RAB untuk ${state.project.name}` : 'Belum ada RAB');
      setText('budget-spent', 'Rp0');
      setText('budget-pill', 'Belum ada RAB');
      const pillNode = el('budget-pill');
      if (pillNode) pillNode.className = 'pill';
      setHTML('budget-stack', '');
      setHTML('budget-legend', '');
      setText('insight-title', 'Belum ada insight');
      setText('insight-text', 'Jalankan analisis untuk melihat potensi penghematan.');
      return;
    }

    const breakdown = rab.breakdown || {};
    const total = Number(rab.total_estimate) || Object.values(breakdown).reduce((sum, value) => sum + (Number(value) || 0), 0);
    setText('budget-sub', `${state.project?.name || 'Proyek'} · RAB ${moneyShort(total)}`);
    setText('budget-spent', moneyShort(total));

    let pillText = 'Tanpa batas budget';
    let pillClass = 'pill';
    if (limit > 0) {
      const pct = Math.round((total / limit) * 1000) / 10;
      pillText = `${formatNumber(pct, 1)}% dari budget`;
      pillClass = `pill ${pct > 100 ? 'pill-warn' : 'pill-ok'}`;
    }
    const pillNode = el('budget-pill');
    if (pillNode) { pillNode.className = pillClass; pillNode.textContent = pillText; }

    const segments = Object.keys(budgetLabels)
      .map((key) => ({ key, label: budgetLabels[key], value: Number(breakdown[key]) || 0, color: budgetColors[key] }))
      .filter((item) => item.value > 0);

    setHTML('budget-stack', segments.map((item) => {
      const pct = total > 0 ? Math.round((item.value / total) * 1000) / 10 : 0;
      return `<span class="stack-seg ${item.color}" style="width:${pct}%" title="${item.label} ${pct}%"></span>`;
    }).join(''));

    setHTML('budget-legend', segments.map((item) => (
      `<li><span class="swatch ${item.color}"></span> ${item.label} <strong>${moneyShort(item.value)}</strong></li>`
    )).join(''));

    const savings = Number(optimization?.potential_savings) || 0;
    if (savings > 0) {
      const first = (optimization.suggestions || [])[0];
      setText('insight-title', `Potensi penghematan ${moneyShort(savings)}`);
      setText('insight-text', first ? `${first.area}: ${first.optimized}. ${first.reason || ''}`.trim() : 'Budget Optimization Agent menemukan efisiensi material.');
    } else {
      setText('insight-title', 'Tidak ada penghematan signifikan');
      setText('insight-text', 'RAB sudah sesuai dengan katalog harga dan batas anggaran.');
    }
  }

  /* ------------------------------ Approvals ------------------------------ */

  function pendingApprovals() {
    return (state.analysis?.approvals || []).filter((approval) => approval.status === 'pending');
  }

  function updateApprovalBadge() {
    const count = pendingApprovals().length || state.dashboard?.pending_approvals || 0;
    const button = el('btn-approval');
    if (button) {
      button.classList.toggle('has-dot', count > 0);
      button.title = count > 0 ? `${count} approval menunggu keputusan` : 'Tidak ada approval tertunda';
    }
    const bell = el('btn-notif');
    if (bell) bell.classList.toggle('has-dot', (state.dashboard?.unread_notifications || 0) > 0);
  }

  function openApproval() {
    const approvals = pendingApprovals();
    if (!state.analysis) {
      toast('Pilih proyek yang sudah dianalisis terlebih dahulu.', 'warn');
      return;
    }
    if (!approvals.length) {
      toast('Tidak ada approval tertunda untuk proyek ini.', 'info');
      return;
    }
    state.approvals = approvals;
    state.approvalIndex = 0;
    renderApprovalStep();
    openModal(el('approval-modal'));
  }

  function renderApprovalStep() {
    const approval = state.approvals[state.approvalIndex];
    if (!approval) return;

    const total = state.approvals.length;
    setText('approval-progress', total > 1 ? `Keputusan ${state.approvalIndex + 1} dari ${total}` : 'Satu keputusan diperlukan');
    setText('approval-title', approval.decision_type === 'budget_approval'
      ? 'Approval anggaran'
      : approval.decision_type === 'safety_approval'
        ? 'Approval kualitas & keselamatan'
        : 'Approval diperlukan');
    setText('approval-sub', approval.title || 'Keputusan manusia diperlukan sebelum agen melanjutkan.');

    const issues = state.analysis?.qa_report?.issues || [];
    const findings = [];
    if (approval.description) findings.push({ tag: 'Ringkasan', tone: 'pill', text: approval.description });
    issues.slice(0, 4).forEach((issue) => findings.push({
      tag: issue.code || issue.severity || 'Temuan',
      tone: issue.severity === 'critical' ? 'pill-warn' : 'pill',
      text: issue.message,
    }));

    setHTML('approval-findings', findings.length
      ? findings.map((item) => `<li><span class="pill ${item.tone}">${esc(item.tag)}</span> ${esc(item.text)}</li>`).join('')
      : '<li>Tidak ada detail temuan tambahan.</li>');

    const options = (approval.options && approval.options.length ? approval.options : [
      { value: 'approve', label: 'Setujui', description: 'Agen melanjutkan.' },
      { value: 'reject', label: 'Tolak', description: 'Agen menahan eksekusi.' },
    ]);

    setHTML('approval-options', `<legend>Pilih tindakan</legend>${options.map((option, index) => `
      <label class="radio">
        <input type="radio" name="approval" value="${esc(option.value)}" ${index === 0 ? 'checked' : ''}>
        <span><strong>${esc(option.label)}</strong><small>${esc(option.description || '')}</small></span>
      </label>`).join('')}`);
  }

  async function submitApproval() {
    const approval = state.approvals[state.approvalIndex];
    if (!approval) return;
    const selected = qs('input[name="approval"]:checked');
    if (!selected) { toast('Pilih salah satu tindakan.', 'warn'); return; }

    const submit = el('approval-submit');
    submit.disabled = true;
    const original = submit.innerHTML;
    submit.textContent = 'Mengirim…';

    try {
      const result = await api.decide(state.analysis.id, approval.id, { selected_option: selected.value });
      toast(selected.value === 'reject'
        ? 'Keputusan ditolak. Agen menahan eksekusi.'
        : selected.value === 'adjust' || selected.value === 'engineer'
          ? 'Revisi diminta. Agen menunggu tindak lanjut.'
          : 'Approval diterima. Agen melanjutkan.', selected.value === 'reject' ? 'warn' : 'success');

      state.approvalIndex += 1;
      if (state.approvalIndex < state.approvals.length) {
        renderApprovalStep();
      } else {
        closeModal(el('approval-modal'));
        await loadDashboard();
        if (state.selectedId) await selectProject(state.selectedId, { silent: true });
      }
      return result;
    } catch (error) {
      toast(error.message, 'warn');
    } finally {
      submit.disabled = false;
      submit.innerHTML = original;
    }
  }

  /* ------------------------------ Analysis ------------------------------ */

  function setRunningUI(project) {
    setText('agents-sub', `Menganalisis ${project.name}…`);
    const pillNode = el('agents-pill');
    if (pillNode) { pillNode.className = 'pill pill-warn'; pillNode.innerHTML = '<span class="dot"></span> Bekerja…'; }
    setText('agent-log-text', 'Orkestrator menjalankan 4 agen berurutan…');
    setHTML('wizard-live', '<span class="dot"></span> Analisis berjalan…');
  }

  async function runAnalysisFor(project, options = {}) {
    if (state.busy) { toast('Analisis lain masih berjalan.', 'warn'); return null; }
    state.busy = true;
    state.selectedId = project.id;
    setRunningUI(project);
    const target = document.getElementById('agents');
    if (options.scroll !== false && target) target.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });

    try {
      const created = await api.analyze(project.id, { mode: options.mode || 'auto' });
      toast('Analisis dijadwalkan. Agen mulai bekerja.', 'success');
      if (created && Array.isArray(created.agents) && !['queued', 'running'].includes(created.status)) {
        state.analysis = created;
        await loadDashboard();
        await selectProject(project.id);
        return created;
      }
      return await pollAnalysis(project.id);
    } catch (error) {
      toast(error.message, 'warn');
      setText('agent-log-text', `Gagal menjalankan analisis: ${error.message}`);
      return null;
    } finally {
      state.busy = false;
      setHTML('wizard-live', '<span class="dot"></span> Terhubung ke API');
    }
  }

  async function pollAnalysis(projectId) {
    const deadline = Date.now() + 180000;
    while (Date.now() < deadline) {
      await sleep(1800);
      let analysis;
      try {
        analysis = await api.getAnalysis(projectId);
      } catch (error) {
        if (error.status === 404) continue;
        throw error;
      }

      if (state.selectedId === projectId) {
        state.analysis = analysis;
        renderAgents();
        renderTimeline();
        renderBudget();
      }

      if (!['queued', 'running'].includes(analysis.status)) {
        await loadDashboard();
        await selectProject(projectId, { silent: true });

        const pending = (analysis.approvals || []).filter((approval) => approval.status === 'pending');
        if (analysis.status === 'waiting_approval') {
          toast(`Analisis selesai. ${pending.length} keputusan menunggu approvalmu.`, 'warn');
          setTimeout(() => openApproval(), 500);
        } else if (analysis.status === 'failed') {
          toast(`Analisis gagal: ${analysis.error || 'lihat detail'}`, 'warn');
        } else {
          toast('Analisis selesai. RAB, timeline, dan laporan QA sudah diperbarui.', 'success');
        }
        return analysis;
      }
    }
    throw new Error('Analisis melewati batas waktu 3 menit. Cek status di kartu agen.');
  }

  /* ------------------------------ Dashboard load ------------------------------ */

  async function loadDashboard() {
    if (!api.getToken()) { renderSignedOut(); return; }
    try {
      const [dash, projects, notifications] = await Promise.all([
        api.dashboard(),
        api.listProjects({ limit: 12 }),
        api.notifications(),
      ]);

      state.dashboard = dash;
      state.projects = projects.items || [];
      state.notifications = notifications.items || [];
      state.user = api.getUser();
      if (state.user) api.setUser(state.user);

      renderUser();
      renderStats();
      renderProjects();
      renderFeed();
      updateApprovalBadge();

      const target = (state.selectedId && state.projects.some((project) => project.id === state.selectedId))
        ? state.selectedId
        : (dash.latest_project_id || state.projects[0]?.id);

      if (target) await selectProject(target, { silent: true });
      else {
        state.project = null;
        state.analysis = null;
        renderAgents();
        renderTimeline();
        renderBudget();
      }
    } catch (error) {
      if (error.status === 401) {
        api.clearSession();
        renderSignedOut();
        openAuth();
        return;
      }
      toast(error.message, 'warn');
    }
  }

  /* ------------------------------ Wizard ------------------------------ */

  function paintWizard() {
    const panels = qsa('[data-wpanel]');
    const dots = qsa('[data-wdot]');
    const back = el('wizard-back');
    const next = el('wizard-next');
    const hint = el('wizard-hint');
    const total = panels.length;

    dots.forEach((dot, index) => {
      dot.classList.toggle('active', index === state.wizardStep);
      dot.classList.toggle('done', index < state.wizardStep);
    });
    if (back) back.disabled = state.wizardStep === 0;
    if (next) {
      next.innerHTML = state.wizardStep === total - 1
        ? 'Buat &amp; analisis <svg class="icon"><use href="#i-check"/></svg>'
        : 'Lanjut <svg class="icon"><use href="#i-chev-right"/></svg>';
    }
    if (hint) hint.textContent = `Langkah ${state.wizardStep + 1} dari ${total}`;
  }

  function showWizardStep(nextStep) {
    const panels = qsa('[data-wpanel]');
    if (nextStep < 0 || nextStep >= panels.length) return;
    const current = panels[state.wizardStep];
    const incoming = panels[nextStep];
    const commit = () => {
      current.classList.remove('active');
      current.style.display = 'none';
      incoming.classList.add('active');
      incoming.style.display = 'block';
      state.wizardStep = nextStep;
      paintWizard();
      if (gsap && !reduced) {
        gsap.fromTo(incoming, { opacity: 0, x: 24 }, { opacity: 1, x: 0, duration: 0.35, ease: 'power2.out' });
      }
    };
    if (!gsap || reduced) { commit(); return; }
    gsap.to(current, { opacity: 0, x: -20, duration: 0.18, onComplete: commit });
  }

  function updateAreaPreview() {
    const length = Number(el('w-length')?.value) || 0;
    const width = Number(el('w-width')?.value) || 0;
    const area = length * width;
    const preview = el('w-area-preview');
    if (preview) preview.textContent = area > 0 ? `${formatNumber(area, 0)} m²` : '—';
    const nameInput = el('w-name');
    if (nameInput && !nameInput.dataset.touched && area > 0) {
      nameInput.value = `Rumah ${el('w-floors')?.value || 2} Lantai ${formatNumber(area, 0)} m²`;
    }
  }

  async function submitWizard() {
    if (state.busy) { toast('Tunggu analisis yang sedang berjalan.', 'warn'); return; }
    const length = Number(el('w-length').value);
    const width = Number(el('w-width').value);
    const budgetMillions = Number(el('w-budget').value);
    const location = (el('w-location').value || '').trim();
    const name = (el('w-name').value || '').trim();

    if (!length || !width || !budgetMillions || !location) {
      toast('Lengkapi panjang, lebar, lokasi, dan budget.', 'warn');
      return;
    }

    const payload = {
      name: name || `Rumah ${el('w-floors').value} Lantai ${location.split(',')[0]}`,
      location,
      budget_limit: Math.round(budgetMillions * 1000000),
      land_info: {
        length,
        width,
        area: length * width,
        location,
      },
      building_requirements: {
        floors: Number(el('w-floors').value),
        bedrooms: Number(el('w-bedrooms').value) || 3,
        bathrooms: Number(el('w-bathrooms').value) || 2,
        style: el('w-style').value,
        quality: el('w-quality').value,
        extra_room: el('w-extra').value,
        priority: el('w-priority').value,
        notes: (el('w-notes').value || '').trim() || undefined,
      },
    };

    const next = el('wizard-next');
    next.disabled = true;
    const original = next.innerHTML;
    next.textContent = 'Membuat proyek…';

    try {
      const project = await api.createProject(payload);
      toast(`Proyek “${project.name}” dibuat.`, 'success');
      state.selectedId = project.id;
      next.innerHTML = original;
      next.disabled = false;
      await loadDashboard();
      await runAnalysisFor(project, { scroll: true });
    } catch (error) {
      toast(error.message, 'warn');
      next.innerHTML = original;
      next.disabled = false;
    }
  }

  function prefillWizard(prompt) {
    const text = String(prompt || '');
    const areaMatch = text.match(/(\d+(?:[.,]\d+)?)\s*m(?:2|²|eter)/i);
    const budgetMatch = text.match(/budget[^\d]*(\d+(?:[.,]\d+)?)\s*(juta|jt|miliar|m)/i)
      || text.match(/(\d+(?:[.,]\d+)?)\s*(juta|jt|miliar)/i);
    const locationMatch = text.match(/\bdi\s+([A-Za-zÀ-ÿ.' ]+?)(?:,|\s+budget|\s+\d|$)/i);
    const bedMatch = text.match(/(\d+)\s*kamar tidur/i);
    const floorMatch = text.match(/(\d+)\s*lantai/i);

    if (areaMatch) {
      const area = Number(areaMatch[1].replace(',', '.'));
      if (area > 0) {
        const length = Math.max(6, Math.round(Math.sqrt(area * 1.2)));
        el('w-length').value = String(length);
        el('w-width').value = String(Math.max(4, Math.round(area / length)));
      }
    }
    if (budgetMatch) {
      let value = Number(budgetMatch[1].replace(',', '.'));
      if (/miliar/i.test(budgetMatch[2])) value *= 1000;
      el('w-budget').value = String(Math.round(value));
    }
    if (locationMatch) {
      const location = locationMatch[1].trim().replace(/[.,]$/, '');
      if (location) el('w-location').value = location;
    }
    if (bedMatch) el('w-bedrooms').value = bedMatch[1];
    if (floorMatch) el('w-floors').value = String(Math.min(3, Math.max(1, Number(floorMatch[1]))));

    const nameInput = el('w-name');
    if (nameInput) nameInput.dataset.touched = '';

    const style = el('w-style').value;
    const place = (el('w-location').value || '').split(',')[0];
    if (nameInput) nameInput.value = `Rumah ${style} ${place}`.trim();
    updateAreaPreview();
    state.wizardStep = 0;
    qsa('[data-wpanel]').forEach((panel, index) => {
      panel.classList.toggle('active', index === 0);
      panel.style.display = index === 0 ? 'block' : 'none';
    });
    paintWizard();

    const wizard = document.getElementById('wizard');
    if (wizard) wizard.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
    toast('Parameter dipindahkan ke formulir. Periksa lalu buat proyek.', 'info');
  }

  /* ------------------------------ Events ------------------------------ */

  function bindAuth() {
    qsa('[data-auth-tab]').forEach((button) => {
      button.addEventListener('click', () => setAuthTab(button.dataset.authTab));
    });
    el('auth-form').addEventListener('submit', handleAuth);
    el('auth-demo').addEventListener('click', useDemo);
    qsa('[data-close-auth]').forEach((node) => node.addEventListener('click', closeAuth));
    el('auth-api-base').textContent = api.BASE;
  }

  function bindWizard() {
    el('wizard-next').addEventListener('click', () => {
      const panels = qsa('[data-wpanel]');
      if (state.wizardStep < panels.length - 1) showWizardStep(state.wizardStep + 1);
      else submitWizard();
    });
    el('wizard-back').addEventListener('click', () => showWizardStep(state.wizardStep - 1));
    ['w-length', 'w-width', 'w-floors', 'w-style', 'w-location'].forEach((id) => {
      const node = el(id);
      if (node) node.addEventListener('input', updateAreaPreview);
      if (node) node.addEventListener('change', updateAreaPreview);
    });
    const nameInput = el('w-name');
    if (nameInput) nameInput.addEventListener('input', () => { nameInput.dataset.touched = '1'; });

    qsa('[data-wpanel]').forEach((panel, index) => {
      panel.style.display = index === 0 ? 'block' : 'none';
    });
    paintWizard();
    updateAreaPreview();
  }

  function cycleFilter() {
    const order = [
      { key: 'all', label: 'Semua status' },
      { key: 'active', label: 'Proyek aktif' },
      { key: 'waiting_approval', label: 'Menunggu approval' },
      { key: 'draft', label: 'Draft' },
    ];
    const current = order.findIndex((item) => item.key === state.filter);
    const next = order[(current + 1) % order.length];
    state.filter = next.key;
    const button = el('filter-status');
    if (button) button.innerHTML = `<svg class="icon"><use href="#i-layers"/></svg> ${next.label}`;
    renderProjects();
  }

  /* ------------------------------ Page Navigation ------------------------------ */

  // Bind navigation events untuk setiap halaman SPA
  function bindPageNav() {
    // Navigation handling
    qsa('.nav-item').forEach((item) => {
      item.addEventListener('click', (event) => {
        event.preventDefault();
        const target = item.getAttribute('href');
        if (target && target.startsWith('#')) {
          router.navigate(target.slice(1));
        }
      });
    });

    el('brand').addEventListener('click', (event) => {
      event.preventDefault();
      router.navigate('dashboard');
    });
  }

  /* ------------------------------ Bind Page Specific Handlers ------------------------------ */

  // Dashboard page handlers
  function bindDashboard() {
    bindPageNav();
    // Existing dashboard handlers...
  }

  // Projects page handlers
  function bindProjects() {
    bindPageNav();
    // Project-specific handlers...
  }

  // Agents page handlers
  function bindAgents() {
    bindPageNav();
    // Agent-specific handlers...
  }

  // Planning page handlers
  function bindPlanning() {
    bindPageNav();
    // Planning-specific handlers...
  }

  // Budget page handlers
  function bindBudget() {
    bindPageNav();
    // Budget-specific handlers...
  }

  // Timeline page handlers
  function bindTimeline() {
    bindPageNav();
    // Timeline-specific handlers...
  }

  // Settings page handlers
  function bindSettings() {
    bindPageNav();
    // Settings-specific handlers...
  }

  /* ------------------------------ Bind All Page Handlers ------------------------------ */

  function bindAllPages() {
    bindDashboard();
    bindProjects();
    bindAgents();
    bindPlanning();
    bindBudget();
    bindTimeline();
    bindSettings();
  }

  /* ------------------------------ Main App ------------------------------ */

  function bindAuth() {

    // Hero form submission
    el('hero-form').addEventListener('submit', (event) => {
      event.preventDefault();
      const value = (el('hero-prompt').value || '').trim();
      if (!value) { toast('Tulis dulu kebutuhan lahanmu.', 'warn'); el('hero-prompt').focus(); return; }
      prefillWizard(value);
    });

    qsa('[data-prompt]').forEach((chip) => {
      chip.addEventListener('click', () => {
        const input = el('hero-prompt');
        if (!input) return;
        input.value = chip.dataset.prompt;
        input.focus();
      });
    });

    qsa('[data-open-approval]').forEach((button) => button.addEventListener('click', openApproval));
    el('btn-approval').addEventListener('click', openApproval);
    el('btn-logout').addEventListener('click', logout);
    el('user-mini').addEventListener('click', (event) => {
      event.preventDefault();
      if (state.user) toast(`${state.user.name} · ${state.user.email}`, 'info');
      else openAuth();
    });

    el('btn-notif').addEventListener('click', async () => {
      if (!api.getToken()) { openAuth(); return; }
      try {
        const result = await api.notifications();
        const items = result.items || [];
        toast(items.length ? `${items[0].title}: ${items[0].message}` : 'Tidak ada notifikasi.', 'info');
        if (result.unread > 0) {
          await api.markAllRead();
          state.notifications = items;
          state.dashboard = { ...(state.dashboard || {}), unread_notifications: 0 };
          renderFeed();
          updateApprovalBadge();
        }
      } catch (error) {
        toast(error.message, 'warn');
      }
    });

    el('filter-status').addEventListener('click', cycleFilter);
    el('search-input').addEventListener('input', RT.debounce((event) => {
      state.search = event.target.value || '';
      renderProjects();
    }, 200));

    el('project-grid').addEventListener('click', (event) => {
      const action = event.target.closest('[data-project-action]');
      const card = event.target.closest('[data-project-id]');
      const id = action?.dataset.projectId || card?.dataset.projectId;
      if (!id) return;
      if (action?.dataset.projectAction === 'analyze') {
        const project = state.projects.find((item) => item.id === Number(id));
        if (project) runAnalysisFor(project);
        return;
      }
      selectProject(id);
    });

    el('budget-detail-btn').addEventListener('click', () => {
      const rab = state.analysis?.rab_estimate;
      if (!rab) { toast('Belum ada RAB. Jalankan analisis terlebih dahulu.', 'warn'); return; }
      const parts = Object.entries(rab.breakdown || {})
        .filter(([, value]) => Number(value) > 0)
        .map(([key, value]) => `${budgetLabels[key] || key}: ${money(value)}`);
      toast(`RAB ${money(rab.total_estimate)} — ${parts.join(' · ')}`, 'info', 6000);
    });

    qsa('[data-close-approval]').forEach((node) => node.addEventListener('click', () => closeModal(el('approval-modal'))));
    el('approval-submit').addEventListener('click', submitApproval);

    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      if (!el('approval-modal').hidden) closeModal(el('approval-modal'));
      else if (!el('auth-modal').hidden) closeAuth();
    });

    // Initialize router
    router.init();
  }

  /* ------------------------------ Boot ------------------------------ */

  async function bootstrap() {
    renderUser();
    if (!api.getToken()) {
      renderSignedOut();
      openAuth();
      return;
    }
    try {
      state.user = await api.me();
      api.setUser(state.user);
      renderUser();
      await loadDashboard();
    } catch (error) {
      if (error.status === 401) {
        api.clearSession();
        renderSignedOut();
        openAuth();
      } else {
        renderSignedOut();
        setAuthError(error.message);
        openAuth();
      }
    }
  }

  function boot() {
    bindAuth();
    bindWizard();
    bindHooks();
    bindScrollButtons(document);
    bootstrap();
  }

  global.RTApp = { state, refresh: loadDashboard, openAuth, runAnalysisFor };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(window);
