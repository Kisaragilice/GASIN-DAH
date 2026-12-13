# Graph Report - GASIN-DAH  (2026-12-13)

## Corpus Check
- 65 files · ~73,322 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 8 file(s) not represented in the graph (top: (none) 5, .example 2, .conf 1)

## Summary
- 875 nodes · 2210 edges · 39 communities (35 shown, 4 thin omitted)
- Extraction: 96% EXTRACTED · 4% INFERRED · 0% AMBIGUOUS · INFERRED: 99 edges (avg confidence: 0.84)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `cd82cae6`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- qs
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
- types.ts
- GSAP Vendor Internals B
- Specialist Agent Design
- GSAP Vendor Internals C
- Tool Execution & Limits
- Local LLM & Cost
- LLM Client
- frontend/package.json
- GsapStatic
- GSAP Animation Core
- GSAP Vendor Internals D
- GSAP Vendor Internals E
- GSAP Vendor Internals F
- Backend API Tests
- Analysis Persistence & Flow
- GSAP Vendor Internals G
- compilerOptions
- scripts
- GSAP Vendor Internals I
- HITL & Competition Narrative
- initDb
- GSAP Vendor Internals J
- GSAP Vendor Internals K
- GSAP Vendor Internals L

## God Nodes (most connected - your core abstractions)
1. `qs()` - 63 edges
2. `icon()` - 62 edges
3. `escapeHtml()` - 60 edges
4. `navigate()` - 30 edges
5. `toast()` - 29 edges
6. `formatNumber()` - 28 edges
7. `emptyState()` - 28 edges
8. `getDb()` - 24 edges
9. `pageHeader()` - 20 edges
10. `animatePage()` - 19 edges

## Surprising Connections (you probably didn't know these)
- `Rumah Tumbuh AI Favicon (House Mark)` --semantically_similar_to--> `Agentic Era: Human-AI Collaboration in the Digital Economy`  [INFERRED] [semantically similar]
  frontend/favicon.svg → software-development.pdf
- `Construction Timeline Card` --semantically_similar_to--> `Construction Progress View with Gantt`  [INFERRED] [semantically similar]
  frontend/index.html → references/uiux-prototype.html
- `AI Agents Status List` --semantically_similar_to--> `Four-Agent Pipeline Status`  [INFERRED] [semantically similar]
  frontend/index.html → references/uiux-prototype.html
- `Auth Modal (Login/Register)` --semantically_similar_to--> `Login Form with Demo Account`  [INFERRED] [semantically similar]
  frontend/index.html → references/login.html
- `Frontend Dashboard Shell (index.html)` --semantically_similar_to--> `Dashboard Prototype View`  [INFERRED] [semantically similar]
  frontend/index.html → references/uiux-prototype.html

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

## Communities (39 total, 4 thin omitted)

### Community 0 - "qs"
Cohesion: 0.05
Nodes (168): animateCounters(), animatePage(), cleanupAnimations(), counterTweens, flashElement(), gsap(), api, clearSession() (+160 more)

### Community 1 - "UI/UX Prototype Screens"
Cohesion: 0.08
Nodes (43): Recent Activity Feed, AI Agents Status List, Human-in-the-Loop Approval Modal, Auth Modal (Login/Register), Budget Summary Card (RAB), Frontend Dashboard Shell (index.html), Hero Prompt Analysis Form, Preloader Element (+35 more)

### Community 2 - "GSAP Core Runtime"
Cohesion: 0.06
Nodes (19): ee(), Jd(), Kd(), la(), Ld(), ma(), Md(), na() (+11 more)

### Community 3 - "Docker Compose Stack"
Cohesion: 0.06
Nodes (37): build, condition, container_name, name, env_file, environment, expose, healthcheck (+29 more)

### Community 4 - "Competition Program Brief"
Cohesion: 0.08
Nodes (36): Rumah Tumbuh AI Favicon (House Mark), Agentic Era: Human-AI Collaboration in the Digital Economy, Mandatory AI Tool Usage Declaration, Awarding Ceremony, Beyond Text Generation (Not a Prompt-Response Wrapper), Software Development Branch, Code and Architecture Freeze After Preliminary, Public Code Repository with README (+28 more)

### Community 5 - "ScrollTrigger Runtime"
Cohesion: 0.07
Nodes (4): gc(), Ja(), Ka(), qb()

### Community 6 - "Backend Dependencies"
Cohesion: 0.09
Nodes (28): dependencies, bcryptjs@^2.4.3, cors@^2.8.5, dotenv@^16.4.7, express@^4.21.2, express-rate-limit@^7.5.0, helmet@^8.0.0, jsonwebtoken@^9.0.2 (+20 more)

### Community 7 - "AI Orchestration Pipeline"
Cohesion: 0.15
Nodes (23): agentTools(), buildAgentUserPrompt(), defaultLLM, estimateCost(), extractJSON(), addDays(), buildApprovals(), buildSummary() (+15 more)

### Community 8 - "Deterministic Tool Library"
Cohesion: 0.13
Nodes (21): applyInflation(), calculateArea(), calculateMaterialQuantity(), calculateROI(), checkCompliance(), checkZoningRules(), clamp(), compareSupplierPrices() (+13 more)

### Community 9 - "Backend Routes & Auth"
Cohesion: 0.11
Nodes (35): createAnalysis(), executeTool(), getDb(), transaction(), ApiError, ok(), parseJson(), parsePagination() (+27 more)

### Community 10 - "Database & Files"
Cohesion: 0.09
Nodes (22): backendRoot, config, here, paths, repoRoot, closeDb(), MATERIALS, resetDbForTests() (+14 more)

### Community 11 - "GSAP Vendor Internals A"
Cohesion: 0.16
Nodes (19): _a(), ac(), Co(), ea(), eb(), ga(), gb(), hb() (+11 more)

### Community 12 - "GSAP Tween Engine"
Cohesion: 0.15
Nodes (17): _assertThisInitialized(), Ec(), Fc(), gc(), ka(), qa(), t(), tb() (+9 more)

### Community 13 - "Project Documentation"
Cohesion: 0.14
Nodes (16): Definition of Done Checklist, Next Development Priorities, AGENTS.md Handoff Document, Secret & Security Rules, Main API Endpoints, API Reference, Common Error Codes, API Response Envelope (+8 more)

### Community 14 - "Agents & API Helpers"
Cohesion: 0.22
Nodes (10): AGENTS, budgetOptimizationFallback(), computeCostEstimate(), computeOptimization(), costEstimationFallback(), housePlanningFallback(), projectInputs(), qualityAssuranceFallback() (+2 more)

### Community 15 - "types.ts"
Cohesion: 0.05
Nodes (46): ApiError, Envelope, getUser(), request(), RequestOptions, setUser(), API_BASE, devPorts (+38 more)

### Community 16 - "GSAP Vendor Internals B"
Cohesion: 0.19
Nodes (12): Bc(), Cq(), Dq(), Jq(), Ha(), Ia(), ob(), tc() (+4 more)

### Community 17 - "Specialist Agent Design"
Cohesion: 0.26
Nodes (13): Agent Architecture Pipeline, Budget Optimization Agent, Cost Estimation Agent, House Planning Agent, Orchestrator + Specialist Agents Pattern, Quality Assurance Agent, Budget Approval, Safety Approval (+5 more)

### Community 18 - "GSAP Vendor Internals C"
Cohesion: 0.15
Nodes (14): A(), B(), F(), G(), dd(), K(), O(), P() (+6 more)

### Community 19 - "Tool Execution & Limits"
Cohesion: 0.18
Nodes (11): Known Limitations & Issues, Tool Call Audit Trail, Auto Execution Mode, Deterministic Calculation Source of Truth, Deterministic Execution Mode, extractJSON Parser, LLM Tool Calling Loop, Small Model Limitations (+3 more)

### Community 20 - "Local LLM & Cost"
Cohesion: 0.25
Nodes (11): Backend + AI Agent Overview, Per-Agent Cost Tracking, Circuit Breaker, Cost Calculation Formula, Cost Tracking, Hardware Recommendations, LM Studio Recommended Settings, Local LLM Setup & Analysis (+3 more)

### Community 22 - "frontend/package.json"
Cohesion: 0.10
Nodes (19): description, devDependencies, esbuild@^0.25.0, typescript@^5.7.2, engines, node, name, private (+11 more)

### Community 23 - "GsapStatic"
Cohesion: 0.12
Nodes (4): GsapContext, GsapStatic, GsapTimeline, Window

### Community 24 - "GSAP Animation Core"
Cohesion: 0.28
Nodes (9): Aa(), Animation(), ha(), ja(), Jc(), Lc(), Ra(), Sa() (+1 more)

### Community 25 - "GSAP Vendor Internals D"
Cohesion: 0.29
Nodes (10): be(), _d(), fa(), ia(), ie(), je(), ke(), le() (+2 more)

### Community 26 - "GSAP Vendor Internals E"
Cohesion: 0.22
Nodes (9): Cb(), J(), mb(), mc(), oc(), Ta(), tb(), Ua() (+1 more)

### Community 27 - "GSAP Vendor Internals F"
Cohesion: 0.27
Nodes (11): df(), ff(), gf(), hf(), jf(), M(), N(), of() (+3 more)

### Community 28 - "Backend API Tests"
Cohesion: 0.38
Nodes (3): createProject(), loginDemo(), request()

### Community 29 - "Analysis Persistence & Flow"
Cohesion: 0.29
Nodes (7): Analysis Status Lifecycle, Analysis Persistence Tables, Claimable Competition Metrics, Persistent Docker Volumes, Approval Decision Flow, Tool Specifications, 15 Deterministic Tools

### Community 30 - "GSAP Vendor Internals G"
Cohesion: 0.29
Nodes (7): Ab(), Bb(), cb(), Context(), fb(), Gw(), zb()

### Community 31 - "compilerOptions"
Cohesion: 0.12
Nodes (16): compilerOptions, forceConsistentCasingInFileNames, isolatedModules, lib, module, moduleResolution, noEmit, noFallthroughCasesInSwitch (+8 more)

### Community 32 - "scripts"
Cohesion: 0.40
Nodes (5): scripts, dev, seed, start, test

### Community 33 - "GSAP Vendor Internals I"
Cohesion: 0.53
Nodes (6): Db(), La(), Ma(), Na(), Qa(), z()

### Community 34 - "HITL & Competition Narrative"
Cohesion: 0.40
Nodes (5): Demo Script, Technical Proposal Outline, Human-in-the-Loop Approval Gate, Human-in-the-Loop Approvals, 3-Step Wizard

### Community 35 - "initDb"
Cohesion: 0.67
Nodes (3): initDb(), seed(), db()

## Knowledge Gaps
- **33 isolated node(s):** `Recent Activity Feed`, `Budget Summary Card (RAB)`, `Hero Prompt Analysis Form`, `Preloader Element`, `AI Quota Sidebar Card` (+28 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 252 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **4 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `initDb()` connect `initDb` to `Backend Routes & Auth`, `Database & Files`?**
  _High betweenness centrality (0.102) - this node is a cross-community bridge._
- **What connects `Recent Activity Feed`, `Budget Summary Card (RAB)`, `Hero Prompt Analysis Form` to the rest of the system?**
  _33 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `qs` be split into smaller, more focused modules?**
  _Cohesion score 0.05174046226677806 - nodes in this community are weakly interconnected._
- **Why does `db()` connect `initDb` to `GSAP Core Runtime`, `GSAP Vendor Internals A`?**
  _High betweenness centrality (0.102) - this node is a cross-community bridge._
- **Should `UI/UX Prototype Screens` be split into smaller, more focused modules?**
  _Cohesion score 0.07777777777777778 - nodes in this community are weakly interconnected._
- **Why does `getDb()` connect `Backend Routes & Auth` to `Database & Files`, `initDb`, `Agents & API Helpers`, `AI Orchestration Pipeline`?**
  _High betweenness centrality (0.048) - this node is a cross-community bridge._
- **Should `GSAP Core Runtime` be split into smaller, more focused modules?**
  _Cohesion score 0.06155632984901278 - nodes in this community are weakly interconnected._