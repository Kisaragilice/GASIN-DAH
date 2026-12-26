# Graph Report - GASIN-DAH  (2026-12-23)

## Corpus Check
- 150 files · ~278,840 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 15 file(s) not represented in the graph (top: (none) 7, .jsonl 3, .example 2)

## Summary
- 4298 nodes · 9170 edges · 218 communities (119 shown, 99 thin omitted)
- Extraction: 97% EXTRACTED · 3% INFERRED · 0% AMBIGUOUS · INFERRED: 290 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `83665edd`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- main.ts
- types.ts
- GSAP Core Runtime
- ApiError
- Competition Program Brief
- web
- three.module.min.js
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
- budget-optimization.js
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
- Ui
- GSAP Vendor Internals G
- cb
- Qa
- drawings.js
- HITL & Competition Narrative
- jl
- GSAP Vendor Internals J
- GSAP Vendor Internals K
- GSAP Vendor Internals L
- inference
- icon
- retrieve.js
- knowledge.js
- build.js
- qs
- utils.ts
- ti
- Nh
- server.py
- qsa
- project-new.ts
- project.js
- inference-cpu
- knowledge-eval-project.mjs
- db.js
- three.d.ts
- zl
- ei
- Kr
- Nr
- lr
- As
- cr
- Oi
- cs
- Ii
- project-detail.ts
- ts
- ThreeViewer
- e
- .parseObject
- Jp
- Yp
- inference-vulkan
- vs
- vu
- .setValues
- Oa
- Np
- .constructor
- gh
- eu
- ch
- hh
- bd
- fp
- rab-export.js
- .copy
- la
- hm
- bi
- co
- bt
- $n
- legacy.js
- specialists/index.js
- ic
- queue.js
- kd
- tr
- vl
- mountFloorPlan
- yr
- jr
- xr
- zp
- Vp
- om
- nl
- inference
- xd
- cost-estimation.js
- cp
- extract.js
- Kn
- ec
- jc
- Fc
- ld
- pm
- pipeline.js
- prompt-to-form.js
- orchestrator.ts
- zl
- bl
- ua
- tu
- up
- analysis-bar.ts
- model-init
- backend
- environment
- ta
- Hn
- nm
- recover-gpu.sh
- house-planning.js
- environment
- scripts
- .parse
- s
- ou
- lm
- Sc
- Zh
- healthcheck
- rp
- Dh
- $h
- hp
- xs
- im
- Zu
- mu
- wh
- volumes
- .constructor
- tahap2.test.js
- Ci
- dp
- WebGLRenderer
- Ph
- ap
- jd
- Rh
- PerspectiveCamera
- Zc
- Z
- Raycaster
- Qp
- Xu
- .constructor
- Fh
- Ih
- Lh
- Oh
- Uh
- SRGBColorSpace
- e2e/package.json
- Color
- Object3D
- Vector2
- AmbientLight
- BufferGeometry
- CanvasTexture
- CircleGeometry
- ConeGeometry
- CylinderGeometry
- DirectionalLight
- EdgesGeometry
- HemisphereLight
- LineBasicMaterial
- Material
- Mesh
- MeshBasicMaterial
- MeshLambertMaterial
- MeshStandardMaterial
- PlaneGeometry
- SphereGeometry
- SpriteMaterial
- Texture
- Vector3
- start-inference.sh
- up.sh
- ACESFilmicToneMapping
- BackSide
- DoubleSide
- RepeatWrapping
- qd
- Sc
- Yu

## God Nodes (most connected - your core abstractions)
1. `Ui` - 109 edges
2. `qs()` - 108 edges
3. `icon()` - 103 edges
4. `escapeHtml()` - 101 edges
5. `ti` - 91 edges
6. `ei` - 73 edges
7. `Nr` - 67 edges
8. `Kr` - 65 edges
9. `As` - 60 edges
10. `cs` - 54 edges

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

## Communities (218 total, 99 thin omitted)

### Community 0 - "main.ts"
Cohesion: 0.17
Nodes (23): request(), runRouteCleanups(), bindPressFeedback(), boot(), ensureUser(), handleRoute(), view(), boundRoots (+15 more)

### Community 1 - "types.ts"
Cohesion: 0.04
Nodes (68): Envelope, RequestOptions, API_BASE, devPorts, ORCHESTRATOR_TIMEOUT_MS, REQUEST_TIMEOUT_MS, RuntimeConfig, duration() (+60 more)

### Community 2 - "GSAP Core Runtime"
Cohesion: 0.08
Nodes (43): Recent Activity Feed, AI Agents Status List, Human-in-the-Loop Approval Modal, Auth Modal (Login/Register), Budget Summary Card (RAB), Frontend Dashboard Shell (index.html), Hero Prompt Analysis Form, Preloader Element (+35 more)

### Community 3 - "ApiError"
Cohesion: 0.05
Nodes (70): getAiQueue(), runQueuedAi(), config, openapi, ApiError, fail(), ok(), parseJson() (+62 more)

### Community 4 - "Competition Program Brief"
Cohesion: 0.06
Nodes (19): ee(), Jd(), Kd(), la(), Ld(), ma(), Md(), na() (+11 more)

### Community 5 - "web"
Cohesion: 0.17
Nodes (12): build, condition, context, backend, web, build, container_name, depends_on (+4 more)

### Community 6 - "three.module.min.js"
Cohesion: 0.01
Nodes (161): _a, aa, ac, ah, ao, ar, bh, Bi (+153 more)

### Community 7 - "AI Orchestration Pipeline"
Cohesion: 0.08
Nodes (36): Rumah Tumbuh AI Favicon (House Mark), Agentic Era: Human-AI Collaboration in the Digital Economy, Mandatory AI Tool Usage Declaration, Awarding Ceremony, Beyond Text Generation (Not a Prompt-Response Wrapper), Software Development Branch, Code and Architecture Freeze After Preliminary, Public Code Repository with README (+28 more)

### Community 8 - "Deterministic Tool Library"
Cohesion: 0.07
Nodes (4): gc(), Ja(), Ka(), qb()

### Community 9 - "Backend Routes & Auth"
Cohesion: 0.09
Nodes (28): dependencies, adm-zip@^0.6.1, cors@^2.8.5, dotenv@^16.4.7, express@^4.21.2, express-rate-limit@^7.5.0, helmet@^8.0.0, @huggingface/transformers@^4.3.2 (+20 more)

### Community 10 - "projects.js"
Cohesion: 0.07
Nodes (53): getProjectDocuments(), estimateCost(), addDays(), AnalysisCancelledError, applyRabValidation(), assertAnalysisActive(), buildApprovals(), buildSummary() (+45 more)

### Community 11 - "GSAP Vendor Internals A"
Cohesion: 0.13
Nodes (22): applyInflation(), calculateArea(), calculateMaterialQuantity(), calculateROI(), checkCompliance(), checkZoningRules(), clamp(), compareSupplierPrices() (+14 more)

### Community 12 - "GSAP Tween Engine"
Cohesion: 0.10
Nodes (19): description, devDependencies, esbuild@^0.25.0, typescript@^5.7.2, engines, node, name, private (+11 more)

### Community 13 - "r"
Cohesion: 0.15
Nodes (20): _a(), ac(), Co(), db(), ea(), eb(), ga(), gb() (+12 more)

### Community 14 - "Agents & API Helpers"
Cohesion: 0.08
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

### Community 18 - "budget-optimization.js"
Cohesion: 0.19
Nodes (16): baselineDetailSchema, budgetOptimizationInputSchema, buildItems(), computeBudgetOptimization(), scenarioSchema, topContributors(), extractAhspCode(), extractAhspCodes() (+8 more)

### Community 19 - "Tool Execution & Limits"
Cohesion: 0.17
Nodes (13): A(), B(), F(), G(), dd(), K(), O(), P() (+5 more)

### Community 20 - "Local LLM & Cost"
Cohesion: 0.26
Nodes (13): Agent Architecture Pipeline, Budget Optimization Agent, Cost Estimation Agent, House Planning Agent, Orchestrator + Specialist Agents Pattern, Quality Assurance Agent, Budget Approval, Safety Approval (+5 more)

### Community 21 - "LLM Client"
Cohesion: 0.17
Nodes (13): Bc(), Cq(), Dq(), Jq(), Ha(), Ia(), ob(), tc() (+5 more)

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
Cohesion: 0.07
Nodes (94): buildPriceIndex(), checkUnitCompatibility(), collectComponents(), COMPONENT_GROUPS, GROUP_LABEL, loadAhsp(), normalizeComponent(), numberOrNull() (+86 more)

### Community 26 - "GSAP Vendor Internals E"
Cohesion: 0.29
Nodes (10): be(), _d(), fa(), ia(), ie(), je(), ke(), le() (+2 more)

### Community 27 - "GSAP Vendor Internals F"
Cohesion: 0.32
Nodes (8): Aa(), Animation(), ha(), ja(), Lc(), Ra(), Sa(), Sb()

### Community 28 - "Backend API Tests"
Cohesion: 0.22
Nodes (9): Cb(), J(), mb(), mc(), oc(), Ta(), tb(), Ua() (+1 more)

### Community 30 - "GSAP Vendor Internals G"
Cohesion: 0.29
Nodes (7): Analysis Status Lifecycle, Analysis Persistence Tables, Claimable Competition Metrics, Persistent Docker Volumes, Approval Decision Flow, Tool Specifications, 15 Deterministic Tools

### Community 31 - "cb"
Cohesion: 0.29
Nodes (7): Ab(), Bb(), cb(), Context(), fb(), Gw(), zb()

### Community 32 - "Qa"
Cohesion: 0.53
Nodes (6): Db(), La(), Ma(), Na(), Qa(), z()

### Community 33 - "drawings.js"
Cohesion: 0.07
Nodes (61): axisLetters(), buildDrawingSheets(), buildPageDescriptors(), CATEGORY_FILL, CATEGORY_LABEL, chooseScale(), computeModel(), dateLabel() (+53 more)

### Community 34 - "HITL & Competition Narrative"
Cohesion: 0.40
Nodes (5): Demo Script, Technical Proposal Outline, Human-in-the-Loop Approval Gate, Human-in-the-Loop Approvals, 3-Step Wizard

### Community 39 - "inference"
Cohesion: 0.05
Nodes (41): context, ADAPTER_PATH, API_TOKEN, HOST, IDLE_UNLOAD_SECONDS, MAX_NEW_TOKENS, MAX_PROMPT_TOKENS, MODEL_ID (+33 more)

### Community 40 - "icon"
Cohesion: 0.13
Nodes (50): animatePage(), api, bindProjectSwitcher(), emptyProjectCard(), pageHeader(), projectSwitcher(), renderNotFound(), renderRoute() (+42 more)

### Community 41 - "retrieve.js"
Cohesion: 0.07
Nodes (38): searchableText(), normalizeText(), ANSWER_STOPWORDS, answerTokens(), assessAnswerable(), CATEGORY_PRIOR, citationFor(), clamp() (+30 more)

### Community 42 - "knowledge.js"
Cohesion: 0.10
Nodes (22): arg(), argv, chat(), citationScore(), loadQuestions(), main(), numberOverlap(), OUT_OF_DOMAIN (+14 more)

### Community 43 - "build.js"
Cohesion: 0.05
Nodes (46): args, options, args, failures, k, report, rows, started (+38 more)

### Community 44 - "qs"
Cohesion: 0.11
Nodes (41): avatarMarkup(), avatarSrc(), bindShellEvents(), closeDrawer(), closePopovers(), mountShell(), NAV_GROUPS, NavItem (+33 more)

### Community 45 - "utils.ts"
Cohesion: 0.11
Nodes (28): metricChips(), projectCard(), breakdownBlock(), renderBudgetContent(), AGENTS, AttentionItem, bindQuickStart(), breakdownBars() (+20 more)

### Community 47 - "Nh"
Cohesion: 0.06
Nodes (10): dh, _h, jh, kh, Nh, qh, Wh(), Xh() (+2 more)

### Community 48 - "server.py"
Cohesion: 0.08
Nodes (19): admin_unload(), background_load(), chat(), ChatMessage, ChatRequest, check_auth(), ensure_model_loaded(), gpu_metrics() (+11 more)

### Community 49 - "qsa"
Cohesion: 0.09
Nodes (36): animateCounters(), animateLanding(), animateLandingScene(), cleanupAnimations(), counterTweens, flashElement(), gsap(), isMobileViewport() (+28 more)

### Community 50 - "project-new.ts"
Cohesion: 0.15
Nodes (26): advance(), bindRoomRows(), bindWizard(), dominantQuality(), EMPTY_VALUES, EXAMPLE_PROMPTS, FIELD_STEP, generate() (+18 more)

### Community 51 - "project.js"
Cohesion: 0.09
Nodes (47): args, lines, manifest, outPath, preprocessedPath, properties, result, sheets (+39 more)

### Community 52 - "inference-cpu"
Cohesion: 0.06
Nodes (32): LLAMA_ARG_HOST, LLAMA_ARG_JINJA, LLAMA_ARG_N_PREDICT, LLAMA_ARG_PORT, external, name, interval, retries (+24 more)

### Community 53 - "knowledge-eval-project.mjs"
Cohesion: 0.10
Nodes (15): args, byType, datasetPath, expectedFacts(), failures, k, normalizeProse(), outPath (+7 more)

### Community 54 - "db.js"
Cohesion: 0.04
Nodes (43): bcryptjs@^2.4.3, [argEmail, argPassword], db, email, existing, password, closeDb(), COLUMN_MIGRATIONS (+35 more)

### Community 55 - "three.d.ts"
Cohesion: 0.13
Nodes (11): three, BoxGeometry, Euler, Group, LineBasicMaterialParameters, LineSegments, MeshBasicMaterialParameters, MeshLambertMaterialParameters (+3 more)

### Community 56 - "zl"
Cohesion: 0.10
Nodes (12): qs, ra, xa(), ya(), d(), f(), g(), u() (+4 more)

### Community 58 - "Kr"
Cohesion: 0.06
Nodes (6): gi(), jn(), Jr(), Kr, qn(), Yn()

### Community 59 - "Nr"
Cohesion: 0.07
Nodes (4): gm, np, Nr, uc

### Community 61 - "As"
Cohesion: 0.09
Nodes (4): As, t(), qu, ym()

### Community 64 - "cs"
Cohesion: 0.06
Nodes (9): bc, cs, ds, fs, gs, hs, ms, ps (+1 more)

### Community 66 - "project-detail.ts"
Cohesion: 0.07
Nodes (70): AnalysisCancelledError, bindProjectPicker(), detailLink(), openApprovalDialog(), renderStep(), PageHeaderOptions, projectPicker(), projectSummaryBar() (+62 more)

### Community 67 - "ts"
Cohesion: 0.09
Nodes (6): cd, fl, id, mh, rc, ts

### Community 68 - "ThreeViewer"
Cohesion: 0.05
Nodes (38): FloorState, COLOR, drawBrick(), drawConcrete(), drawGlass(), drawGrass(), drawPaving(), drawPlaster() (+30 more)

### Community 69 - "e"
Cohesion: 0.09
Nodes (10): e, n(), c(), l(), o(), mp, Vd, c() (+2 more)

### Community 72 - "Yp"
Cohesion: 0.08
Nodes (3): constructor(), setValue(), Yp

### Community 73 - "inference-vulkan"
Cohesion: 0.06
Nodes (32): LLAMA_ARG_HOST, LLAMA_ARG_JINJA, LLAMA_ARG_N_PREDICT, LLAMA_ARG_PORT, external, name, interval, retries (+24 more)

### Community 74 - "vs"
Cohesion: 0.08
Nodes (9): Ku, ma, nu, pu, p(), ru, td, $u (+1 more)

### Community 75 - "vu"
Cohesion: 0.12
Nodes (25): Au(), bu(), Cu(), Du(), Eu(), fu(), gu(), Hu (+17 more)

### Community 76 - ".setValues"
Cohesion: 0.09
Nodes (4): dd, Mh, od, ud

### Community 77 - "Oa"
Cohesion: 0.13
Nodes (8): Ai, Fa(), Ha(), Oa, qa(), Ri, Va(), za()

### Community 79 - ".constructor"
Cohesion: 0.16
Nodes (8): Ft(), Jt(), kt(), Qt(), Xt(), Yt(), zt(), Li

### Community 80 - "gh"
Cohesion: 0.10
Nodes (5): au, gh, Gm, su, zm

### Community 81 - "eu"
Cohesion: 0.12
Nodes (3): eu, iu, xm

### Community 83 - "hh"
Cohesion: 0.10
Nodes (7): Am, bm, Bm, fm, hh, wm, xh

### Community 84 - "bd"
Cohesion: 0.12
Nodes (6): bd, ed(), md(), Md, pd(), rd

### Community 85 - "fp"
Cohesion: 0.22
Nodes (3): fp, Nc, Nd

### Community 86 - "rab-export.js"
Cohesion: 0.09
Nodes (41): allocateRooms(), buildFloorPlans(), CATEGORY_KEYWORDS, categoryForRoom(), clamp(), format(), generateFloorPlan(), KEY_CATEGORY (+33 more)

### Community 90 - "bi"
Cohesion: 0.10
Nodes (11): ai(), bi, ci(), fi(), ia, nc, oi(), ph (+3 more)

### Community 91 - "co"
Cohesion: 0.17
Nodes (22): Ao(), bo(), co(), Do(), fo(), go(), ho(), jo() (+14 more)

### Community 92 - "bt"
Cohesion: 0.09
Nodes (15): ba(), Ea(), Ga(), ii(), ja(), bt(), Rt(), ka() (+7 more)

### Community 93 - "$n"
Cohesion: 0.14
Nodes (3): $n(), rs(), _s

### Community 94 - "legacy.js"
Cohesion: 0.24
Nodes (18): AGENTS, agentTools(), budgetOptimizationAgent(), buildAgentUserPrompt(), computeCostEstimate(), computeOptimization(), costEstimationAgent(), getAgent() (+10 more)

### Community 95 - "specialists/index.js"
Cohesion: 0.20
Nodes (17): runBudgetOptimization(), costEstimationInputSchema, getSpecialist(), listSpecialists(), SPECIALISTS, buildNarrationFacts(), collectNumbers(), compactEntry() (+9 more)

### Community 97 - "queue.js"
Cohesion: 0.16
Nodes (12): AiQueue, AiQueueError, enforceQuota(), extractUsage(), quotaLimitForRole(), quotaStatus(), resetAiQueueForTests(), ROLE_PRIORITY (+4 more)

### Community 98 - "kd"
Cohesion: 0.17
Nodes (3): Gd, o(), kd

### Community 100 - "vl"
Cohesion: 0.23
Nodes (20): vl(), b(), D(), E(), f(), g(), I(), L() (+12 more)

### Community 101 - "mountFloorPlan"
Cohesion: 0.14
Nodes (35): CATEGORY_META, CATEGORY_ORDER, clamp(), cssEscape(), DragState, findFreeSpot(), mountFloorPlan(), activeFloor() (+27 more)

### Community 102 - "yr"
Cohesion: 0.11
Nodes (5): am(), rm, sm(), Tl(), yr

### Community 108 - "nl"
Cohesion: 0.08
Nodes (18): cl(), dl(), el(), gl(), il, Ko, ll(), ml() (+10 more)

### Community 109 - "inference"
Cohesion: 0.15
Nodes (13): model-init, container_name, depends_on, device_cgroup_rules, entrypoint, group_add, image, networks (+5 more)

### Community 110 - "xd"
Cohesion: 0.11
Nodes (4): ad, sd, xd, yd

### Community 111 - "cost-estimation.js"
Cohesion: 0.21
Nodes (16): documentContextStats(), documentSources(), serializeProjectFile(), buildProjectItems(), catalogVolumeMap(), computeCostEstimation(), matchCatalogItem(), runCostEstimation() (+8 more)

### Community 113 - "extract.js"
Cohesion: 0.38
Nodes (11): cleanText(), columnIndex(), decodePdfString(), decodeXml(), extractDocx(), extractFileContent(), extractPdf(), extractXlsx() (+3 more)

### Community 115 - "ec"
Cohesion: 0.12
Nodes (4): ec, Mi(), Xn(), yi

### Community 118 - "ld"
Cohesion: 0.10
Nodes (7): _d(), fd(), gd(), hd, Id(), ld, wd

### Community 120 - "pipeline.js"
Cohesion: 0.19
Nodes (11): buildStageInput(), buildTakeoffProject(), detectStages(), ensureConversationTable(), INTENT_RULES, orchestratorInputSchema, PIPELINE, RUNNERS (+3 more)

### Community 121 - "prompt-to-form.js"
Cohesion: 0.21
Nodes (12): buildRooms(), detectType(), extraRoomsFromPrompt(), number(), PRIORITY_OPTIONS, promptToForm(), QUALITY_GROUPS, QUALITY_OPTIONS (+4 more)

### Community 122 - "orchestrator.ts"
Cohesion: 0.13
Nodes (22): ApiError, mountOrchestrator(), refreshHistory(), renderError(), renderHistory(), renderResult(), setBusy(), stageCard() (+14 more)

### Community 123 - "zl"
Cohesion: 0.10
Nodes (14): Fl, hl(), j(), q(), li, Ma(), pi, ri (+6 more)

### Community 128 - "analysis-bar.ts"
Cohesion: 0.23
Nodes (18): ACTIVE_STATUSES, elapsedText(), ensureHost(), formatDuration(), host(), notifyAnalysisStarted(), parseServerTime(), progressOf() (+10 more)

### Community 129 - "model-init"
Cohesion: 0.17
Nodes (11): command, entrypoint, image, restart, volumes, name, networks, rumah-tumbuh (+3 more)

### Community 130 - "backend"
Cohesion: 0.20
Nodes (10): container_name, env_file, expose, image, networks, restart, volumes, path (+2 more)

### Community 131 - "environment"
Cohesion: 0.18
Nodes (11): environment, ADMIN_EMAILS, AI_API_KEY, AI_BASE_URL, AI_MODEL, DATABASE_PATH, KNOWLEDGE_DB_PATH, KNOWLEDGE_MODEL_DIR (+3 more)

### Community 133 - "Hn"
Cohesion: 0.18
Nodes (5): as, Hn, nr, _p, ql

### Community 134 - "nm"
Cohesion: 0.24
Nodes (4): Dm(), nm, a(), o()

### Community 135 - "recover-gpu.sh"
Cohesion: 0.36
Nodes (14): as_root(), bus_failure(), container_exists(), container_running(), detect_gpu(), die(), health_ok(), log() (+6 more)

### Community 136 - "house-planning.js"
Cohesion: 0.29
Nodes (10): areaForRoom(), benchmarkFor(), computeHousePlanning(), defaultProgram(), GENERIC_ROOM, housePlanningInputSchema, resolveProgram(), roomSchema (+2 more)

### Community 137 - "environment"
Cohesion: 0.29
Nodes (7): LLAMA_ALIAS, LLAMA_CPU_THREADS, LLAMA_CTX_SIZE, LLAMA_LORA_PATH, LLAMA_MODEL_PATH, LLAMA_SLEEP_IDLE_SECONDS, environment

### Community 139 - "scripts"
Cohesion: 0.17
Nodes (12): scripts, admin:create, ai:eval, dev, knowledge:build, knowledge:eval, knowledge:eval:project, knowledge:model (+4 more)

### Community 140 - ".parse"
Cohesion: 0.25
Nodes (5): s(), r(), i(), pp, si()

### Community 141 - "s"
Cohesion: 0.36
Nodes (7): s(), B(), H(), O(), P(), V(), z()

### Community 142 - "ou"
Cohesion: 0.17
Nodes (4): ju, lu, ou, Tm

### Community 146 - "healthcheck"
Cohesion: 0.54
Nodes (8): healthcheck, interval, retries, start_period, test, timeout, healthcheck, healthcheck

### Community 153 - "Zu"
Cohesion: 0.22
Nodes (3): es, Mm, Zu

### Community 154 - "mu"
Cohesion: 0.18
Nodes (4): da(), r(), mu, n

### Community 156 - "volumes"
Cohesion: 0.29
Nodes (7): name, name, name, volumes, backend-data, backend-uploads, gasin-dah-models

### Community 158 - ".constructor"
Cohesion: 0.16
Nodes (3): Gu, a(), o()

### Community 159 - "tahap2.test.js"
Cohesion: 0.23
Nodes (8): createProject(), loginDemo(), PNG_1X1, pngBuffer, request(), runAnalysis(), uploadDir, uploadFile()

### Community 163 - "Ph"
Cohesion: 0.50
Nodes (3): ih, lh(), Ph

### Community 164 - "ap"
Cohesion: 0.23
Nodes (3): ap, Rp(), sp

### Community 165 - "jd"
Cohesion: 0.17
Nodes (3): jd, lp, op

### Community 169 - "Z"
Cohesion: 0.67
Nodes (3): Ib(), Jb(), Z()

### Community 174 - ".constructor"
Cohesion: 0.22
Nodes (5): Gl, Ka, A(), C(), R()

### Community 182 - "e2e/package.json"
Cohesion: 0.22
Nodes (8): description, name, private, scripts, install:browsers, test, type, version

## Knowledge Gaps
- **38 isolated node(s):** `SRGBColorSpace`, `ACESFilmicToneMapping`, `BackSide`, `DoubleSide`, `RepeatWrapping` (+33 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 1623 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **99 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `ti` connect `ti` to `Hn`, `three.module.min.js`, `s`, `rp`, `Dh`, `$h`, `.constructor`, `.constructor`, `Nh`, `Kr`, `As`, `cs`, `ts`, `vs`, `.setValues`, `Oa`, `.constructor`, `gh`, `eu`, `.copy`, `.toArray`, `bi`, `kd`, `nl`, `xd`, `ld`, `zl`, `up`?**
  _High betweenness centrality (0.030) - this node is a cross-community bridge._
- **What connects `SRGBColorSpace`, `ACESFilmicToneMapping`, `BackSide` to the rest of the system?**
  _38 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `types.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.03850425768233987 - nodes in this community are weakly interconnected._
- **Why does `ei` connect `ei` to `.getNormalMatrix`, `three.module.min.js`, `.premultiply`, `ti`, `.clone`, `.divideScalar`, `.copy`, `bi`, `Nr`, `bt`, `As`, `up`?**
  _High betweenness centrality (0.025) - this node is a cross-community bridge._
- **Should `GSAP Core Runtime` be split into smaller, more focused modules?**
  _Cohesion score 0.07777777777777778 - nodes in this community are weakly interconnected._
- **Why does `Kr` connect `Kr` to `ts`, `jd`, `three.module.min.js`, `.parseObject`, `nm`, `nl`, `.setValues`, `.constructor`, `.constructor`, `xd`, `hh`, `qd`, `ld`, `zl`, `Zu`, `zl`, `As`, `up`?**
  _High betweenness centrality (0.023) - this node is a cross-community bridge._
- **Should `ApiError` be split into smaller, more focused modules?**
  _Cohesion score 0.053479381443298966 - nodes in this community are weakly interconnected._