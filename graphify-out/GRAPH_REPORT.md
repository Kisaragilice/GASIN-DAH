# Graph Report - GASIN-DAH  (2026-12-14)

## Corpus Check
- 77 files · ~106,920 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 12 file(s) not represented in the graph (top: (none) 5, .jsonl 3, .example 2)

## Summary
- 1127 nodes · 2823 edges · 63 communities (57 shown, 6 thin omitted)
- Extraction: 96% EXTRACTED · 4% INFERRED · 0% AMBIGUOUS · INFERRED: 99 edges (avg confidence: 0.84)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `b9dd1cf9`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- qs
- types.ts
- GSAP Core Runtime
- Docker Compose Stack
- Competition Program Brief
- ScrollTrigger Runtime
- config.js
- AI Orchestration Pipeline
- Deterministic Tool Library
- Backend Routes & Auth
- Database & Files
- GSAP Vendor Internals A
- GSAP Tween Engine
- r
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
- cb
- Qa
- project-detail.ts
- HITL & Competition Narrative
- store.js
- GSAP Vendor Internals J
- GSAP Vendor Internals K
- GSAP Vendor Internals L
- projects.js
- budget.ts
- retrieve.js
- main.ts
- embedder.js
- animations.ts
- build.js
- icon
- knowledge-eval.mjs
- KnowledgeEngine
- escapeHtml
- project-new.ts
- project.js
- ui.ts
- knowledge-eval-project.mjs
- api.ts
- utils.ts
- handleRoute
- server.js
- landing.ts
- config.ts
- gb
- knowledge.test.js
- request

## God Nodes (most connected - your core abstractions)
1. `qs()` - 69 edges
2. `escapeHtml()` - 69 edges
3. `icon()` - 69 edges
4. `navigate()` - 30 edges
5. `formatNumber()` - 30 edges
6. `emptyState()` - 30 edges
7. `toast()` - 29 edges
8. `getDb()` - 24 edges
9. `renderDashboard()` - 22 edges
10. `animatePage()` - 21 edges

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

## Communities (63 total, 6 thin omitted)

### Community 0 - "qs"
Cohesion: 0.14
Nodes (30): brandMarkup(), bindShellEvents(), closeDrawer(), closePopovers(), mountShell(), NAV_GROUPS, NavItem, navMarkup() (+22 more)

### Community 1 - "types.ts"
Cohesion: 0.10
Nodes (21): BudgetSummary, AgentExecution, AnalysisStatus, ApprovalOption, BuildingRequirements, CostTracking, LandInfo, LoginResult (+13 more)

### Community 2 - "GSAP Core Runtime"
Cohesion: 0.08
Nodes (43): Recent Activity Feed, AI Agents Status List, Human-in-the-Loop Approval Modal, Auth Modal (Login/Register), Budget Summary Card (RAB), Frontend Dashboard Shell (index.html), Hero Prompt Analysis Form, Preloader Element (+35 more)

### Community 3 - "Docker Compose Stack"
Cohesion: 0.11
Nodes (30): ApiError, ok(), parseJson(), parsePagination(), validate(), wrap(), adminOnly(), authRequired() (+22 more)

### Community 4 - "Competition Program Brief"
Cohesion: 0.06
Nodes (19): ee(), Jd(), Kd(), la(), Ld(), ma(), Md(), na() (+11 more)

### Community 5 - "ScrollTrigger Runtime"
Cohesion: 0.06
Nodes (39): build, condition, container_name, name, env_file, environment, expose, healthcheck (+31 more)

### Community 6 - "config.js"
Cohesion: 0.14
Nodes (11): args, options, backendRoot, config, here, paths, repoRoot, closeDb() (+3 more)

### Community 7 - "AI Orchestration Pipeline"
Cohesion: 0.08
Nodes (36): Rumah Tumbuh AI Favicon (House Mark), Agentic Era: Human-AI Collaboration in the Digital Economy, Mandatory AI Tool Usage Declaration, Awarding Ceremony, Beyond Text Generation (Not a Prompt-Response Wrapper), Software Development Branch, Code and Architecture Freeze After Preliminary, Public Code Repository with README (+28 more)

### Community 8 - "Deterministic Tool Library"
Cohesion: 0.07
Nodes (4): gc(), Ja(), Ka(), qb()

### Community 9 - "Backend Routes & Auth"
Cohesion: 0.06
Nodes (37): dependencies, bcryptjs@^2.4.3, cors@^2.8.5, dotenv@^16.4.7, express@^4.21.2, express-rate-limit@^7.5.0, helmet@^8.0.0, @huggingface/transformers@^4.3.2 (+29 more)

### Community 10 - "Database & Files"
Cohesion: 0.15
Nodes (23): agentTools(), defaultLLM, estimateCost(), extractJSON(), addDays(), buildApprovals(), buildSummary(), buildTimeline() (+15 more)

### Community 11 - "GSAP Vendor Internals A"
Cohesion: 0.13
Nodes (21): applyInflation(), calculateArea(), calculateMaterialQuantity(), calculateROI(), checkCompliance(), checkZoningRules(), clamp(), compareSupplierPrices() (+13 more)

### Community 12 - "GSAP Tween Engine"
Cohesion: 0.10
Nodes (19): description, devDependencies, esbuild@^0.25.0, typescript@^5.7.2, engines, node, name, private (+11 more)

### Community 13 - "r"
Cohesion: 0.14
Nodes (20): initDb(), seed(), _a(), ac(), Co(), db(), ea(), eb() (+12 more)

### Community 14 - "Agents & API Helpers"
Cohesion: 0.09
Nodes (6): GsapContext, GsapScrollTriggerInstance, GsapScrollTriggerStatic, GsapStatic, GsapTimeline, Window

### Community 15 - "compilerOptions"
Cohesion: 0.12
Nodes (16): compilerOptions, forceConsistentCasingInFileNames, isolatedModules, lib, module, moduleResolution, noEmit, noFallthroughCasesInSwitch (+8 more)

### Community 16 - "GSAP Vendor Internals B"
Cohesion: 0.15
Nodes (17): _assertThisInitialized(), Ec(), Fc(), gc(), ka(), qa(), t(), tb() (+9 more)

### Community 17 - "Specialist Agent Design"
Cohesion: 0.14
Nodes (16): Definition of Done Checklist, Next Development Priorities, AGENTS.md Handoff Document, Secret & Security Rules, Main API Endpoints, API Reference, Common Error Codes, API Response Envelope (+8 more)

### Community 18 - "GSAP Vendor Internals C"
Cohesion: 0.21
Nodes (11): AGENTS, budgetOptimizationFallback(), buildAgentUserPrompt(), computeCostEstimate(), computeOptimization(), costEstimationFallback(), housePlanningFallback(), projectInputs() (+3 more)

### Community 19 - "Tool Execution & Limits"
Cohesion: 0.17
Nodes (13): A(), B(), F(), G(), dd(), K(), O(), P() (+5 more)

### Community 20 - "Local LLM & Cost"
Cohesion: 0.26
Nodes (13): Agent Architecture Pipeline, Budget Optimization Agent, Cost Estimation Agent, House Planning Agent, Orchestrator + Specialist Agents Pattern, Quality Assurance Agent, Budget Approval, Safety Approval (+5 more)

### Community 21 - "LLM Client"
Cohesion: 0.19
Nodes (13): Bc(), Cq(), Dq(), Jq(), Ha(), Ia(), ob(), tc() (+5 more)

### Community 22 - "executeTool Dispatcher"
Cohesion: 0.18
Nodes (11): Known Limitations & Issues, Tool Call Audit Trail, Auto Execution Mode, Deterministic Calculation Source of Truth, Deterministic Execution Mode, extractJSON Parser, LLM Tool Calling Loop, Small Model Limitations (+3 more)

### Community 23 - "Backend + AI Agent Overview"
Cohesion: 0.25
Nodes (11): Backend + AI Agent Overview, Per-Agent Cost Tracking, Circuit Breaker, Cost Calculation Formula, Cost Tracking, Hardware Recommendations, LM Studio Recommended Settings, Local LLM Setup & Analysis (+3 more)

### Community 24 - "GSAP Animation Core"
Cohesion: 0.32
Nodes (8): df(), ff(), gf(), hf(), N(), of(), pf(), qf()

### Community 26 - "GSAP Vendor Internals E"
Cohesion: 0.31
Nodes (9): be(), _d(), ia(), ie(), je(), ke(), le(), oe() (+1 more)

### Community 27 - "GSAP Vendor Internals F"
Cohesion: 0.28
Nodes (9): Aa(), Animation(), ha(), ja(), Jc(), Lc(), Ra(), Sa() (+1 more)

### Community 28 - "Backend API Tests"
Cohesion: 0.22
Nodes (9): Cb(), J(), mb(), mc(), oc(), Ta(), tb(), Ua() (+1 more)

### Community 29 - "Analysis Persistence & Flow"
Cohesion: 0.38
Nodes (3): createProject(), loginDemo(), request()

### Community 30 - "GSAP Vendor Internals G"
Cohesion: 0.29
Nodes (7): Analysis Status Lifecycle, Analysis Persistence Tables, Claimable Competition Metrics, Persistent Docker Volumes, Approval Decision Flow, Tool Specifications, 15 Deterministic Tools

### Community 31 - "cb"
Cohesion: 0.29
Nodes (7): Ab(), Bb(), cb(), Context(), fb(), Gw(), zb()

### Community 32 - "Qa"
Cohesion: 0.53
Nodes (6): Db(), La(), Ma(), Na(), Qa(), z()

### Community 33 - "project-detail.ts"
Cohesion: 0.21
Nodes (26): renderList(), AGENT_LABEL, agentRow(), aiTab(), approvalRow(), bindDocuments(), bindTab(), breakdownBlock() (+18 more)

### Community 34 - "HITL & Competition Narrative"
Cohesion: 0.40
Nodes (5): Demo Script, Technical Proposal Outline, Human-in-the-Loop Approval Gate, Human-in-the-Loop Approvals, 3-Step Wizard

### Community 35 - "store.js"
Cohesion: 0.19
Nodes (13): AHSP_CATEGORIES, buildFilterClause(), buildFtsQuery(), ensureDirForFile(), initSchema(), listCategories(), normalizeFilterValue(), openStore() (+5 more)

### Community 39 - "projects.js"
Cohesion: 0.16
Nodes (15): createAnalysis(), getDb(), safeJson(), ownedProject(), analyzeSchema, buildingSchema, createProjectSchema, getOwnedProject() (+7 more)

### Community 40 - "budget.ts"
Cohesion: 0.25
Nodes (17): api, bindProjectSwitcher(), projectSwitcher(), bindActions(), breakdownBlock(), RAB_LABELS, renderBody(), renderBudgetContent() (+9 more)

### Community 41 - "retrieve.js"
Cohesion: 0.11
Nodes (26): CATEGORIES, searchableText(), normalizeText(), ANSWER_STOPWORDS, answerTokens(), assessAnswerable(), CATEGORY_PRIOR, citationFor() (+18 more)

### Community 42 - "main.ts"
Cohesion: 0.15
Nodes (19): bindProjectPicker(), emptyProjectCard(), projectCard(), bindQuickStart(), pollAnalysis(), bindToolbar(), renderPagination(), link() (+11 more)

### Community 43 - "embedder.js"
Cohesion: 0.13
Nodes (12): dirArgIndex, addFeature(), features(), fnv1a(), HashEmbedder, isLocalModelAvailable(), l2Normalize(), LocalEmbedder (+4 more)

### Community 44 - "animations.ts"
Cohesion: 0.37
Nodes (12): animateCounters(), animateLanding(), animatePage(), cleanupAnimations(), counterTweens, flashElement(), gsap(), isMobileViewport() (+4 more)

### Community 45 - "build.js"
Cohesion: 0.17
Nodes (21): MATERIALS, SUPPLIERS, buildKnowledgeIndex(), readAppPrices(), readJsonlFile(), sha256File(), categoryFor(), contentHash() (+13 more)

### Community 46 - "icon"
Cohesion: 0.15
Nodes (33): pageHeader(), renderNotFound(), renderRoute(), view(), renderAgents(), renderBudget(), activeProjects(), AGENTS (+25 more)

### Community 47 - "knowledge-eval.mjs"
Cohesion: 0.14
Nodes (7): args, failures, k, report, rows, started, stripCode

### Community 49 - "escapeHtml"
Cohesion: 0.44
Nodes (11): bindAccount(), bindProfile(), feedItem(), healthBlock(), llmBlock(), loadNotifications(), loadSystem(), renderSettings() (+3 more)

### Community 50 - "project-new.ts"
Cohesion: 0.26
Nodes (11): bindWizard(), showError(), validateStep(), DEFAULT_MODEL, parsePrefill(), readForm(), STEPS, submitProject() (+3 more)

### Community 51 - "project.js"
Cohesion: 0.08
Nodes (47): args, lines, manifest, outPath, preprocessedPath, properties, result, sheets (+39 more)

### Community 52 - "ui.ts"
Cohesion: 0.15
Nodes (19): AnalysisCancelledError, detailLink(), openApprovalDialog(), PageHeaderOptions, projectPicker(), projectSummaryBar(), runAnalysisFlow(), statCard() (+11 more)

### Community 53 - "knowledge-eval-project.mjs"
Cohesion: 0.11
Nodes (13): args, byType, datasetPath, expectedFacts(), failures, k, outPath, parseIdNumber() (+5 more)

### Community 54 - "api.ts"
Cohesion: 0.13
Nodes (13): Envelope, RequestOptions, AgentMeta, AnalysisSummary, AnalyzeResponse, DashboardData, HealthResponse, LlmMeta (+5 more)

### Community 55 - "utils.ts"
Cohesion: 0.19
Nodes (9): renderStep(), ProjectStatus, closeDialog(), DialogOptions, openDialog(), parseDate(), relativeTime(), STATUS_META (+1 more)

### Community 56 - "handleRoute"
Cohesion: 0.29
Nodes (11): boot(), ensureUser(), handleRoute(), clearSession(), getToken(), getUser(), isAuthenticated(), SessionPayload (+3 more)

### Community 57 - "server.js"
Cohesion: 0.33
Nodes (7): openapi, fail(), requestLogger(), router, router, createApp(), startServer()

### Community 58 - "landing.ts"
Cohesion: 0.22
Nodes (6): BrandOptions, BrandTone, SOURCES, AGENTS, LANDING_NAV, renderLanding()

### Community 59 - "config.ts"
Cohesion: 0.33
Nodes (4): API_BASE, devPorts, REQUEST_TIMEOUT_MS, RuntimeConfig

### Community 60 - "gb"
Cohesion: 0.33
Nodes (6): gb(), hb(), lb(), oa(), ob(), Wa()

### Community 61 - "knowledge.test.js"
Cohesion: 0.67
Nodes (3): loginDemo(), request(), tmpDb

## Knowledge Gaps
- **33 isolated node(s):** `Definition of Done Checklist`, `Next Development Priorities`, `Secret & Security Rules`, `Main API Endpoints`, `Common Error Codes` (+28 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 338 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **6 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `initDb()` connect `r` to `config.js`, `projects.js`?**
  _High betweenness centrality (0.121) - this node is a cross-community bridge._
- **What connects `Definition of Done Checklist`, `Next Development Priorities`, `Secret & Security Rules` to the rest of the system?**
  _33 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `qs` be split into smaller, more focused modules?**
  _Cohesion score 0.1443850267379679 - nodes in this community are weakly interconnected._
- **Why does `db()` connect `r` to `Competition Program Brief`?**
  _High betweenness centrality (0.120) - this node is a cross-community bridge._
- **Should `types.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.09523809523809523 - nodes in this community are weakly interconnected._
- **Why does `s()` connect `r` to `Competition Program Brief`, `GSAP Vendor Internals B`, `GSAP Animation Core`, `gb`, `cb`?**
  _High betweenness centrality (0.050) - this node is a cross-community bridge._
- **Should `GSAP Core Runtime` be split into smaller, more focused modules?**
  _Cohesion score 0.07777777777777778 - nodes in this community are weakly interconnected._