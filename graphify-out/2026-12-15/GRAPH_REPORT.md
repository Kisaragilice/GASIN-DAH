# Graph Report - GASIN-DAH  (2026-12-15)

## Corpus Check
- 108 files · ~152,151 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 13 file(s) not represented in the graph (top: (none) 6, .jsonl 3, .example 2)

## Summary
- 1431 nodes · 3736 edges · 57 communities (53 shown, 4 thin omitted)
- Extraction: 97% EXTRACTED · 3% INFERRED · 0% AMBIGUOUS · INFERRED: 126 edges (avg confidence: 0.84)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `c8d8c2ea`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- main.ts
- types.ts
- GSAP Core Runtime
- ApiError
- Competition Program Brief
- ScrollTrigger Runtime
- server.js
- AI Orchestration Pipeline
- Deterministic Tool Library
- Backend Routes & Auth
- projects.js
- GSAP Vendor Internals A
- GSAP Tween Engine
- r
- Agents & API Helpers
- compilerOptions
- GSAP Vendor Internals B
- Specialist Agent Design
- legacy.js
- Tool Execution & Limits
- Local LLM & Cost
- LLM Client
- executeTool Dispatcher
- Backend + AI Agent Overview
- GSAP Animation Core
- round
- GSAP Vendor Internals E
- GSAP Vendor Internals F
- Backend API Tests
- utils.ts
- GSAP Vendor Internals G
- cb
- Qa
- ai/orchestrator.js
- HITL & Competition Narrative
- middleware/auth.js
- GSAP Vendor Internals J
- GSAP Vendor Internals K
- GSAP Vendor Internals L
- inference
- icon
- retrieve.js
- knowledge.js
- embedder.js
- animations.ts
- build.js
- qs
- knowledge-eval.mjs
- server.py
- settings.ts
- project-new.ts
- project.js
- project-detail.ts
- knowledge-eval-project.mjs
- ref_node_fs
- files.js
- KnowledgeEngine

## God Nodes (most connected - your core abstractions)
1. `icon()` - 69 edges
2. `qs()` - 69 edges
3. `escapeHtml()` - 69 edges
4. `round()` - 31 edges
5. `navigate()` - 30 edges
6. `emptyState()` - 30 edges
7. `formatNumber()` - 30 edges
8. `ApiError` - 29 edges
9. `toast()` - 29 edges
10. `requireNumber()` - 27 edges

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

## Communities (57 total, 4 thin omitted)

### Community 0 - "main.ts"
Cohesion: 0.14
Nodes (28): cleanupAnimations(), request(), setBreadcrumb(), runRouteCleanups(), boot(), ensureUser(), handleRoute(), renderNotFound() (+20 more)

### Community 1 - "types.ts"
Cohesion: 0.06
Nodes (45): ApiError, Envelope, RequestOptions, API_BASE, devPorts, REQUEST_TIMEOUT_MS, RuntimeConfig, AGENT_LABEL (+37 more)

### Community 2 - "GSAP Core Runtime"
Cohesion: 0.08
Nodes (43): Recent Activity Feed, AI Agents Status List, Human-in-the-Loop Approval Modal, Auth Modal (Login/Register), Budget Summary Card (RAB), Frontend Dashboard Shell (index.html), Hero Prompt Analysis Form, Preloader Element (+35 more)

### Community 3 - "ApiError"
Cohesion: 0.09
Nodes (27): detectStages(), ensureConversationTable(), orchestratorInputSchema, PIPELINE, CALCULATIONS, listCalculations(), summarizeForPrompt(), ApiError (+19 more)

### Community 4 - "Competition Program Brief"
Cohesion: 0.06
Nodes (19): ee(), Jd(), Kd(), la(), Ld(), ma(), Md(), na() (+11 more)

### Community 5 - "ScrollTrigger Runtime"
Cohesion: 0.05
Nodes (44): build, condition, container_name, name, env_file, environment, expose, healthcheck (+36 more)

### Community 6 - "server.js"
Cohesion: 0.16
Nodes (14): getSpecialist(), listSpecialists(), openapi, fail(), wrap(), requestLogger(), router, router (+6 more)

### Community 7 - "AI Orchestration Pipeline"
Cohesion: 0.08
Nodes (36): Rumah Tumbuh AI Favicon (House Mark), Agentic Era: Human-AI Collaboration in the Digital Economy, Mandatory AI Tool Usage Declaration, Awarding Ceremony, Beyond Text Generation (Not a Prompt-Response Wrapper), Software Development Branch, Code and Architecture Freeze After Preliminary, Public Code Repository with README (+28 more)

### Community 8 - "Deterministic Tool Library"
Cohesion: 0.07
Nodes (4): gc(), Ja(), Ka(), qb()

### Community 9 - "Backend Routes & Auth"
Cohesion: 0.06
Nodes (39): dependencies, bcryptjs@^2.4.3, cors@^2.8.5, dotenv@^16.4.7, express@^4.21.2, express-rate-limit@^7.5.0, helmet@^8.0.0, @huggingface/transformers@^4.3.2 (+31 more)

### Community 10 - "projects.js"
Cohesion: 0.13
Nodes (25): createAnalysis(), getAnalysisDetail(), getLatestAnalysis(), parseJson(), parseProject(), getDb(), transaction(), ok() (+17 more)

### Community 11 - "GSAP Vendor Internals A"
Cohesion: 0.13
Nodes (22): applyInflation(), calculateArea(), calculateMaterialQuantity(), calculateROI(), checkCompliance(), checkZoningRules(), clamp(), compareSupplierPrices() (+14 more)

### Community 12 - "GSAP Tween Engine"
Cohesion: 0.10
Nodes (19): description, devDependencies, esbuild@^0.25.0, typescript@^5.7.2, engines, node, name, private (+11 more)

### Community 13 - "r"
Cohesion: 0.16
Nodes (19): _a(), ac(), Co(), ea(), eb(), ga(), gb(), hb() (+11 more)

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

### Community 18 - "legacy.js"
Cohesion: 0.07
Nodes (65): buildStageInput(), INTENT_RULES, RUNNERS, runPipeline(), summarizePipeline(), budgetOptimizationInputSchema, buildItems(), computeBudgetOptimization() (+57 more)

### Community 19 - "Tool Execution & Limits"
Cohesion: 0.15
Nodes (14): A(), B(), F(), G(), dd(), K(), O(), P() (+6 more)

### Community 20 - "Local LLM & Cost"
Cohesion: 0.26
Nodes (13): Agent Architecture Pipeline, Budget Optimization Agent, Cost Estimation Agent, House Planning Agent, Orchestrator + Specialist Agents Pattern, Quality Assurance Agent, Budget Approval, Safety Approval (+5 more)

### Community 21 - "LLM Client"
Cohesion: 0.19
Nodes (12): Bc(), Cq(), Dq(), Jq(), Ha(), Ia(), ob(), tc() (+4 more)

### Community 22 - "executeTool Dispatcher"
Cohesion: 0.18
Nodes (11): Known Limitations & Issues, Tool Call Audit Trail, Auto Execution Mode, Deterministic Calculation Source of Truth, Deterministic Execution Mode, extractJSON Parser, LLM Tool Calling Loop, Small Model Limitations (+3 more)

### Community 23 - "Backend + AI Agent Overview"
Cohesion: 0.25
Nodes (11): Backend + AI Agent Overview, Per-Agent Cost Tracking, Circuit Breaker, Cost Calculation Formula, Cost Tracking, Hardware Recommendations, LM Studio Recommended Settings, Local LLM Setup & Analysis (+3 more)

### Community 24 - "GSAP Animation Core"
Cohesion: 0.27
Nodes (11): df(), ff(), gf(), hf(), jf(), M(), N(), of() (+3 more)

### Community 25 - "round"
Cohesion: 0.09
Nodes (74): buildPriceIndex(), checkUnitCompatibility(), collectComponents(), COMPONENT_GROUPS, GROUP_LABEL, loadAhsp(), normalizeComponent(), numberOrNull() (+66 more)

### Community 26 - "GSAP Vendor Internals E"
Cohesion: 0.29
Nodes (10): be(), _d(), fa(), ia(), ie(), je(), ke(), le() (+2 more)

### Community 27 - "GSAP Vendor Internals F"
Cohesion: 0.28
Nodes (9): Aa(), Animation(), ha(), ja(), Jc(), Lc(), Ra(), Sa() (+1 more)

### Community 28 - "Backend API Tests"
Cohesion: 0.22
Nodes (9): Cb(), J(), mb(), mc(), oc(), Ta(), tb(), Ua() (+1 more)

### Community 29 - "utils.ts"
Cohesion: 0.13
Nodes (20): bindShellEvents(), closeDrawer(), closePopovers(), mountShell(), NAV_GROUPS, NavItem, navMarkup(), notifItem() (+12 more)

### Community 30 - "GSAP Vendor Internals G"
Cohesion: 0.29
Nodes (7): Analysis Status Lifecycle, Analysis Persistence Tables, Claimable Competition Metrics, Persistent Docker Volumes, Approval Decision Flow, Tool Specifications, 15 Deterministic Tools

### Community 31 - "cb"
Cohesion: 0.29
Nodes (7): Ab(), Bb(), cb(), Context(), fb(), Gw(), zb()

### Community 32 - "Qa"
Cohesion: 0.53
Nodes (6): Db(), La(), Ma(), Na(), Qa(), z()

### Community 33 - "ai/orchestrator.js"
Cohesion: 0.24
Nodes (14): estimateCost(), addDays(), buildApprovals(), buildSummary(), buildTimeline(), clamp(), FACT_KEY, formatIDR() (+6 more)

### Community 34 - "HITL & Competition Narrative"
Cohesion: 0.40
Nodes (5): Demo Script, Technical Proposal Outline, Human-in-the-Loop Approval Gate, Human-in-the-Loop Approvals, 3-Step Wizard

### Community 35 - "middleware/auth.js"
Cohesion: 0.25
Nodes (9): adminOnly(), authRequired(), publicUser(), signToken(), findUserByEmail(), loginSchema, profileSchema, registerSchema (+1 more)

### Community 39 - "inference"
Cohesion: 0.05
Nodes (40): context, ADAPTER_PATH, API_TOKEN, HOST, MAX_NEW_TOKENS, MAX_PROMPT_TOKENS, MODEL_ID, MODEL_PATH (+32 more)

### Community 40 - "icon"
Cohesion: 0.16
Nodes (45): animatePage(), api, bindProjectSwitcher(), emptyProjectCard(), pageHeader(), projectCard(), projectPicker(), projectSummaryBar() (+37 more)

### Community 41 - "retrieve.js"
Cohesion: 0.11
Nodes (34): normalizeText(), ANSWER_STOPWORDS, answerTokens(), assessAnswerable(), CATEGORY_PRIOR, citationFor(), clamp(), cleanFilters() (+26 more)

### Community 42 - "knowledge.js"
Cohesion: 0.11
Nodes (21): arg(), argv, chat(), citationScore(), loadQuestions(), main(), numberOverlap(), OUT_OF_DOMAIN (+13 more)

### Community 43 - "embedder.js"
Cohesion: 0.08
Nodes (19): args, options, dirArgIndex, backendRoot, config, here, paths, repoRoot (+11 more)

### Community 44 - "animations.ts"
Cohesion: 0.16
Nodes (21): animateCounters(), animateLanding(), counterTweens, flashElement(), gsap(), isMobileViewport(), reduceMotion(), scrollTrigger() (+13 more)

### Community 45 - "build.js"
Cohesion: 0.15
Nodes (23): buildKnowledgeIndex(), readAppPrices(), readJsonlFile(), sha256File(), CATEGORIES, categoryFor(), contentHash(), embeddingTextFor() (+15 more)

### Community 46 - "qs"
Cohesion: 0.15
Nodes (32): refreshQuota(), updateApprovalBadge(), updateNotificationDot(), updateQuotaCard(), bindActions(), breakdownBlock(), renderBudgetContent(), activeProjects() (+24 more)

### Community 47 - "knowledge-eval.mjs"
Cohesion: 0.10
Nodes (9): args, failures, k, report, rows, started, stripCode, tmpDb (+1 more)

### Community 48 - "server.py"
Cohesion: 0.10
Nodes (12): background_load(), chat(), ChatMessage, ChatRequest, check_auth(), health(), lifespan(), load_model() (+4 more)

### Community 49 - "settings.ts"
Cohesion: 0.40
Nodes (9): bindAccount(), bindProfile(), feedItem(), healthBlock(), llmBlock(), loadNotifications(), loadSystem(), renderSettings() (+1 more)

### Community 50 - "project-new.ts"
Cohesion: 0.25
Nodes (13): bindWizard(), showError(), validateStep(), DEFAULT_MODEL, paintStep(), parsePrefill(), readForm(), renderProjectNew() (+5 more)

### Community 51 - "project.js"
Cohesion: 0.08
Nodes (47): args, lines, manifest, outPath, preprocessedPath, properties, result, sheets (+39 more)

### Community 52 - "project-detail.ts"
Cohesion: 0.13
Nodes (31): AnalysisCancelledError, bindProjectPicker(), detailLink(), openApprovalDialog(), renderStep(), PageHeaderOptions, runAnalysisFlow(), statCard() (+23 more)

### Community 53 - "knowledge-eval-project.mjs"
Cohesion: 0.10
Nodes (15): args, byType, datasetPath, expectedFacts(), failures, k, normalizeProse(), outPath (+7 more)

### Community 54 - "ref_node_fs"
Cohesion: 0.09
Nodes (20): closeDb(), initDb(), MATERIALS, resetDbForTests(), seed(), SUPPLIERS, createProject(), FINALS (+12 more)

### Community 55 - "files.js"
Cohesion: 0.20
Nodes (8): ALLOWED_EXT, ALLOWED_MIME, ownedProject(), resolveStoredPath(), router, storage, upload, uploadRoot

## Knowledge Gaps
- **33 isolated node(s):** `Definition of Done Checklist`, `Next Development Priorities`, `Secret & Security Rules`, `Main API Endpoints`, `Common Error Codes` (+28 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 429 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **4 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `db()` connect `ref_node_fs` to `Competition Program Brief`, `r`, `knowledge-eval.mjs`?**
  _High betweenness centrality (0.112) - this node is a cross-community bridge._
- **What connects `Definition of Done Checklist`, `Next Development Priorities`, `Secret & Security Rules` to the rest of the system?**
  _33 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `main.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.1350806451612903 - nodes in this community are weakly interconnected._
- **Why does `s()` connect `r` to `GSAP Vendor Internals B`, `GSAP Animation Core`, `Competition Program Brief`, `cb`?**
  _High betweenness centrality (0.044) - this node is a cross-community bridge._
- **Should `types.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.05656108597285068 - nodes in this community are weakly interconnected._
- **Why does `eb()` connect `r` to `GSAP Vendor Internals B`, `GSAP Vendor Internals F`, `Competition Program Brief`, `ref_node_fs`?**
  _High betweenness centrality (0.022) - this node is a cross-community bridge._
- **Should `GSAP Core Runtime` be split into smaller, more focused modules?**
  _Cohesion score 0.07777777777777778 - nodes in this community are weakly interconnected._