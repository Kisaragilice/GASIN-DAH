# Graph Report - RUMAH-TUMBUH1-main  (2026-12-13)

## Corpus Check
- 54 files · ~78,313 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 8 file(s) not represented in the graph (top: (none) 5, .example 2, .conf 1)

## Summary
- 895 nodes · 2277 edges · 49 communities (45 shown, 4 thin omitted)
- Extraction: 96% EXTRACTED · 4% INFERRED · 0% AMBIGUOUS · INFERRED: 99 edges (avg confidence: 0.84)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `12a11d4b`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- ui.ts
- UI/UX Prototype Screens
- GSAP Core Runtime
- Docker Compose Stack
- Competition Program Brief
- ScrollTrigger Runtime
- Backend Dependencies
- AI Orchestration Pipeline
- Deterministic Tool Library
- Backend Routes & Auth
- Database & Files
- GSAP Vendor Internals A
- GSAP Tween Engine
- Project Documentation
- Agents & API Helpers
- compilerOptions
- GSAP Vendor Internals B
- Specialist Agent Design
- GSAP Vendor Internals C
- Tool Execution & Limits
- Local LLM & Cost
- LLM Client
- executeTool Dispatcher
- Backend + AI Agent Overview
- GSAP Animation Core
- GSAP Vendor Internals D
- GSAP Vendor Internals E
- GSAP Vendor Internals F
- Backend API Tests
- Analysis Persistence & Flow
- GSAP Vendor Internals G
- t
- Qa
- GSAP Vendor Internals I
- HITL & Competition Narrative
- v
- GSAP Vendor Internals J
- GSAP Vendor Internals K
- GSAP Vendor Internals L
- icon
- main.ts
- qs
- project-detail.ts
- dashboard.ts
- utils.ts
- project-new.ts
- escapeHtml
- projects.ts
- bindWizard

## God Nodes (most connected - your core abstractions)
1. `icon()` - 69 edges
2. `qs()` - 67 edges
3. `escapeHtml()` - 65 edges
4. `navigate()` - 30 edges
5. `emptyState()` - 30 edges
6. `formatNumber()` - 30 edges
7. `toast()` - 29 edges
8. `getDb()` - 24 edges
9. `animatePage()` - 23 edges
10. `renderDashboard()` - 22 edges

## Surprising Connections (you probably didn't know these)
- `Rumah Tumbuh AI Favicon (House Mark)` --semantically_similar_to--> `Agentic Era: Human-AI Collaboration in the Digital Economy`  [INFERRED] [semantically similar]
  frontend/favicon.svg → software-development.pdf
- `Construction Timeline Card` --semantically_similar_to--> `Construction Progress View with Gantt`  [INFERRED] [semantically similar]
  frontend/index.html → references/uiux-prototype.html
- `Secret & Security Rules` --semantically_similar_to--> `Production Security Notes`  [INFERRED] [semantically similar]
  AGENTS.md → docs/DEPLOYMENT.md
- `AI Agents Status List` --semantically_similar_to--> `Four-Agent Pipeline Status`  [INFERRED] [semantically similar]
  frontend/index.html → references/uiux-prototype.html
- `Auth Modal (Login/Register)` --semantically_similar_to--> `Login Form with Demo Account`  [INFERRED] [semantically similar]
  frontend/index.html → references/login.html

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Four Mandatory Agentic Solution Requirements** — software_development_beyond_text_generation, software_development_tool_calling, software_development_task_decomposition, software_development_human_in_the_loop [EXTRACTED 1.00]
- **Competition Lifecycle: Preliminary, Final, Voting, Awarding** — software_development_preliminary_stage, software_development_final_stage, software_development_juara_favorit_voting, software_development_awarding [EXTRACTED 1.00]
- **Four-Agent Orchestration Pipeline** — docs_agent_architecture_orchestrator_pattern, docs_agent_architecture_house_planning_agent, docs_agent_architecture_cost_estimation_agent, docs_agent_architecture_budget_optimization_agent, docs_agent_architecture_quality_assurance_agent, docs_agent_architecture_tool_calling_loop [EXTRACTED 1.00]
- **Human-in-the-Loop Approval System** — docs_human_in_the_loop_approval_gate, docs_human_in_the_loop_budget_approval, docs_human_in_the_loop_safety_approval, docs_human_in_the_loop_approval_flow, docs_agent_architecture_analysis_status [EXTRACTED 1.00]
- **Preliminary Submission Bundle (3 Documents + 3 Links)** — software_development_technical_proposal, software_development_poster_karya, software_development_originality_statement, software_development_code_repository, software_development_live_deployment, software_development_demo_video [EXTRACTED 1.00]
- **Prototype Screen-to-Screen Navigation Flow** — references_uiux_prototype_dashboard_view, references_uiux_prototype_projects_view, references_uiux_prototype_new_project_wizard, references_uiux_prototype_project_detail_tabs, references_uiux_prototype_ai_workspace_chat, references_uiux_prototype_house_plan_view, references_uiux_prototype_budget_rab_view, references_uiux_prototype_construction_view, references_uiux_prototype_reports_view, references_uiux_prototype_notifications_view, references_uiux_prototype_settings_view [EXTRACTED 1.00]
- **Frontend Session, Analysis, Approval and Notification Flow** — frontend_readme_session_flow, frontend_readme_analysis_polling, frontend_readme_approval_flow, frontend_index_auth_modal, frontend_index_approval_modal [INFERRED 0.85]
- **LLM Resilience Strategy (Circuit Breaker + Deterministic Fallback)** — docs_agent_architecture_circuit_breaker, docs_agent_architecture_deterministic_mode, readme_llm_fallback_circuit_breaker, docs_local_llm_small_model_limitations, docs_local_llm_qwen_35_4b [INFERRED 0.85]
- **JavaScript-Free Prototype State Mechanisms** — references_readme_no_js_interaction, references_readme_hash_navigation, references_login_alt_views, references_uiux_prototype_new_project_wizard, references_uiux_prototype_house_plan_view [INFERRED 0.85]

## Communities (49 total, 4 thin omitted)

### Community 0 - "ui.ts"
Cohesion: 0.14
Nodes (28): AnalysisCancelledError, bindProjectPicker(), detailLink(), openApprovalDialog(), renderStep(), PageHeaderOptions, projectPicker(), projectSummaryBar() (+20 more)

### Community 1 - "UI/UX Prototype Screens"
Cohesion: 0.05
Nodes (43): ApiError, Envelope, request(), RequestOptions, setUser(), API_BASE, devPorts, REQUEST_TIMEOUT_MS (+35 more)

### Community 2 - "GSAP Core Runtime"
Cohesion: 0.08
Nodes (43): Recent Activity Feed, AI Agents Status List, Human-in-the-Loop Approval Modal, Auth Modal (Login/Register), Budget Summary Card (RAB), Frontend Dashboard Shell (index.html), Hero Prompt Analysis Form, Preloader Element (+35 more)

### Community 3 - "Docker Compose Stack"
Cohesion: 0.11
Nodes (35): createAnalysis(), executeTool(), getDb(), transaction(), ApiError, ok(), parseJson(), parsePagination() (+27 more)

### Community 4 - "Competition Program Brief"
Cohesion: 0.06
Nodes (17): ee(), Jd(), Kd(), la(), Ld(), ma(), Md(), na() (+9 more)

### Community 5 - "ScrollTrigger Runtime"
Cohesion: 0.06
Nodes (37): build, condition, container_name, name, env_file, environment, expose, healthcheck (+29 more)

### Community 6 - "Backend Dependencies"
Cohesion: 0.09
Nodes (22): backendRoot, config, here, paths, repoRoot, closeDb(), MATERIALS, resetDbForTests() (+14 more)

### Community 7 - "AI Orchestration Pipeline"
Cohesion: 0.08
Nodes (36): Rumah Tumbuh AI Favicon (House Mark), Agentic Era: Human-AI Collaboration in the Digital Economy, Mandatory AI Tool Usage Declaration, Awarding Ceremony, Beyond Text Generation (Not a Prompt-Response Wrapper), Software Development Branch, Code and Architecture Freeze After Preliminary, Public Code Repository with README (+28 more)

### Community 8 - "Deterministic Tool Library"
Cohesion: 0.07
Nodes (4): gc(), Ja(), Ka(), qb()

### Community 9 - "Backend Routes & Auth"
Cohesion: 0.09
Nodes (28): dependencies, bcryptjs@^2.4.3, cors@^2.8.5, dotenv@^16.4.7, express@^4.21.2, express-rate-limit@^7.5.0, helmet@^8.0.0, jsonwebtoken@^9.0.2 (+20 more)

### Community 10 - "Database & Files"
Cohesion: 0.15
Nodes (23): agentTools(), buildAgentUserPrompt(), defaultLLM, estimateCost(), extractJSON(), addDays(), buildApprovals(), buildSummary() (+15 more)

### Community 11 - "GSAP Vendor Internals A"
Cohesion: 0.13
Nodes (21): applyInflation(), calculateArea(), calculateMaterialQuantity(), calculateROI(), checkCompliance(), checkZoningRules(), clamp(), compareSupplierPrices() (+13 more)

### Community 12 - "GSAP Tween Engine"
Cohesion: 0.10
Nodes (19): description, devDependencies, esbuild@^0.25.0, typescript@^5.7.2, engines, node, name, private (+11 more)

### Community 13 - "Project Documentation"
Cohesion: 0.15
Nodes (14): Co(), ga(), hb(), Jc(), lb(), Lc(), oa(), ob() (+6 more)

### Community 14 - "Agents & API Helpers"
Cohesion: 0.12
Nodes (4): GsapContext, GsapStatic, GsapTimeline, Window

### Community 15 - "compilerOptions"
Cohesion: 0.12
Nodes (16): compilerOptions, forceConsistentCasingInFileNames, isolatedModules, lib, module, moduleResolution, noEmit, noFallthroughCasesInSwitch (+8 more)

### Community 16 - "GSAP Vendor Internals B"
Cohesion: 0.24
Nodes (11): _assertThisInitialized(), gc(), qa(), Timeline(), Tween(), ua(), va(), w() (+3 more)

### Community 17 - "Specialist Agent Design"
Cohesion: 0.14
Nodes (16): Definition of Done Checklist, Next Development Priorities, AGENTS.md Handoff Document, Secret & Security Rules, Main API Endpoints, API Reference, Common Error Codes, API Response Envelope (+8 more)

### Community 18 - "GSAP Vendor Internals C"
Cohesion: 0.22
Nodes (10): AGENTS, budgetOptimizationFallback(), computeCostEstimate(), computeOptimization(), costEstimationFallback(), housePlanningFallback(), projectInputs(), qualityAssuranceFallback() (+2 more)

### Community 19 - "Tool Execution & Limits"
Cohesion: 0.20
Nodes (10): A(), B(), F(), G(), dd(), K(), O(), P() (+2 more)

### Community 20 - "Local LLM & Cost"
Cohesion: 0.26
Nodes (13): Agent Architecture Pipeline, Budget Optimization Agent, Cost Estimation Agent, House Planning Agent, Orchestrator + Specialist Agents Pattern, Quality Assurance Agent, Budget Approval, Safety Approval (+5 more)

### Community 21 - "LLM Client"
Cohesion: 0.15
Nodes (16): Bc(), Cq(), Dq(), Jq(), Ha(), Ia(), ob(), pc() (+8 more)

### Community 22 - "executeTool Dispatcher"
Cohesion: 0.18
Nodes (11): Known Limitations & Issues, Tool Call Audit Trail, Auto Execution Mode, Deterministic Calculation Source of Truth, Deterministic Execution Mode, extractJSON Parser, LLM Tool Calling Loop, Small Model Limitations (+3 more)

### Community 23 - "Backend + AI Agent Overview"
Cohesion: 0.25
Nodes (11): Backend + AI Agent Overview, Per-Agent Cost Tracking, Circuit Breaker, Cost Calculation Formula, Cost Tracking, Hardware Recommendations, LM Studio Recommended Settings, Local LLM Setup & Analysis (+3 more)

### Community 24 - "GSAP Animation Core"
Cohesion: 0.27
Nodes (12): s(), df(), ff(), gf(), hf(), jf(), M(), N() (+4 more)

### Community 26 - "GSAP Vendor Internals E"
Cohesion: 0.25
Nodes (11): be(), _d(), ea(), fa(), ia(), ie(), je(), ke() (+3 more)

### Community 27 - "GSAP Vendor Internals F"
Cohesion: 0.38
Nodes (7): Aa(), Animation(), ha(), ja(), Ra(), Sa(), Sb()

### Community 28 - "Backend API Tests"
Cohesion: 0.22
Nodes (9): Cb(), J(), mb(), mc(), oc(), Ta(), tb(), Ua() (+1 more)

### Community 29 - "Analysis Persistence & Flow"
Cohesion: 0.38
Nodes (3): createProject(), loginDemo(), request()

### Community 30 - "GSAP Vendor Internals G"
Cohesion: 0.29
Nodes (7): Analysis Status Lifecycle, Analysis Persistence Tables, Claimable Competition Metrics, Persistent Docker Volumes, Approval Decision Flow, Tool Specifications, 15 Deterministic Tools

### Community 31 - "t"
Cohesion: 0.16
Nodes (15): Ab(), Bb(), cb(), Context(), Ec(), fb(), Fc(), gb() (+7 more)

### Community 32 - "Qa"
Cohesion: 0.53
Nodes (6): Db(), La(), Ma(), Na(), Qa(), z()

### Community 33 - "GSAP Vendor Internals I"
Cohesion: 0.40
Nodes (5): scripts, dev, seed, start, test

### Community 34 - "HITL & Competition Narrative"
Cohesion: 0.40
Nodes (5): Demo Script, Technical Proposal Outline, Human-in-the-Loop Approval Gate, Human-in-the-Loop Approvals, 3-Step Wizard

### Community 35 - "v"
Cohesion: 0.25
Nodes (8): initDb(), seed(), _a(), ac(), db(), eb(), ta(), v()

### Community 39 - "icon"
Cohesion: 0.21
Nodes (28): bindProjectSwitcher(), pageHeader(), projectSwitcher(), renderAgents(), bindActions(), breakdownBlock(), RAB_LABELS, renderBody() (+20 more)

### Community 40 - "main.ts"
Cohesion: 0.15
Nodes (23): cleanupAnimations(), clearSession(), getToken(), getUser(), setBreadcrumb(), Cleanup, cleanups, onRouteCleanup() (+15 more)

### Community 41 - "qs"
Cohesion: 0.22
Nodes (19): bindShellEvents(), closeDrawer(), closePopovers(), mountShell(), NAV_GROUPS, NavItem, navMarkup(), notifItem() (+11 more)

### Community 42 - "project-detail.ts"
Cohesion: 0.24
Nodes (19): AGENT_LABEL, agentRow(), aiTab(), approvalRow(), breakdownBlock(), documentsTab(), overviewTab(), planningTab() (+11 more)

### Community 43 - "dashboard.ts"
Cohesion: 0.16
Nodes (18): activeProjects(), AGENTS, AttentionItem, bindQuickStart(), breakdownBars(), buildAttention(), CLOSED_STATUS, dashboardArea() (+10 more)

### Community 44 - "utils.ts"
Cohesion: 0.20
Nodes (13): animateCounters(), animatePage(), counterTweens, flashElement(), gsap(), renderLanding(), DialogOptions, parseDate() (+5 more)

### Community 45 - "project-new.ts"
Cohesion: 0.20
Nodes (15): api, applyTab(), bindLogin(), nextTarget(), renderLogin(), setError(), submitAuth(), Tab (+7 more)

### Community 46 - "escapeHtml"
Cohesion: 0.44
Nodes (11): bindAccount(), bindProfile(), feedItem(), healthBlock(), llmBlock(), loadNotifications(), loadSystem(), renderSettings() (+3 more)

### Community 47 - "projects.ts"
Cohesion: 0.36
Nodes (8): emptyProjectCard(), projectCard(), bindToolbar(), renderPagination(), link(), renderProjects(), sortProjects(), STATUS_OPTIONS

### Community 48 - "bindWizard"
Cohesion: 0.47
Nodes (6): bindWizard(), showError(), validateStep(), readForm(), updateSummary(), set()

## Knowledge Gaps
- **33 isolated node(s):** `Definition of Done Checklist`, `Next Development Priorities`, `Secret & Security Rules`, `Main API Endpoints`, `Common Error Codes` (+28 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 258 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **4 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `initDb()` connect `v` to `Docker Compose Stack`, `Backend Dependencies`?**
  _High betweenness centrality (0.097) - this node is a cross-community bridge._
- **What connects `Definition of Done Checklist`, `Next Development Priorities`, `Secret & Security Rules` to the rest of the system?**
  _33 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `ui.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.1443850267379679 - nodes in this community are weakly interconnected._
- **Why does `db()` connect `v` to `Competition Program Brief`?**
  _High betweenness centrality (0.097) - this node is a cross-community bridge._
- **Should `UI/UX Prototype Screens` be split into smaller, more focused modules?**
  _Cohesion score 0.054693877551020405 - nodes in this community are weakly interconnected._
- **Why does `getDb()` connect `Docker Compose Stack` to `GSAP Vendor Internals C`, `Database & Files`, `v`, `Backend Dependencies`?**
  _High betweenness centrality (0.046) - this node is a cross-community bridge._
- **Should `GSAP Core Runtime` be split into smaller, more focused modules?**
  _Cohesion score 0.07777777777777778 - nodes in this community are weakly interconnected._