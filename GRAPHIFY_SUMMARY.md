# Graphify Analysis Summary - Rumah Tumbuh AI

**Generated:** 2026-12-13  
**Mode:** `--code-only` (AST extraction only, no LLM)

---

## Overview

- **Total Nodes:** 875
- **Total Edges:** 2,210
- **Communities:** 39
- **Extraction:** 96% EXTRACTED, 4% INFERRED, 0% AMBIGUOUS
- **Graph Files:** `graphify-out/graph.json`, `graphify-out/graph.html`, `graphify-out/GRAPH_REPORT.md`

---

## Key Findings

### God Nodes (Most Connected)

| Rank | Node | Connections |
|------|------|-------------|
| 1 | `qs()` | 63 edges |
| 2 | `icon()` | 62 edges |
| 3 | `escapeHtml()` | 60 edges |
| 4 | `navigate()` | 30 edges |
| 5 | `toast()` | 29 edges |
| 6 | `emptyState()` | 28 edges |
| 7 | `formatNumber()` | 28 edges |
| 8 | `getDb()` | 24 edges |
| 9 | `pageHeader()` | 20 edges |
| 10 | `animatePage()` | 19 edges |

### Strongest Communities (Highest Cohesion)

| Cohesion | Community | Key Nodes |
|----------|-----------|-----------|
| 0.67 | `initDb` | `initDb()`, `seed()`, `db()` |
| 0.53 | `Qa` | QA-related nodes |
| 0.40 | `HITL & Competition Narrative` | Approval flow, wizard |
| 0.40 | `GSAP Vendor Internals I` | Build scripts |
| 0.38 | `Analysis Persistence & Flow` | Project, login, request |
| 0.29 | `cb`, `GSAP Vendor Internals E`, `GSAP Vendor Internals F`, `GSAP Animation Core` | Various internals |

### Cross-Community Bridges (High Betweenness)

- `initDb()` - Connects to Docker Compose, Backend Dependencies, Project Documentation
- `db()` - Bridges Competition Brief, Project Documentation, Database & Files
- `getDb()` - Links Docker Stack, GSAP Internals, Database & Files, initDb, Backend Dependencies

---

## Architecture Insights

### Frontend Structure
- **Shell:** Single-page application with History API routing
- **Design System:** CAT theme (yellow #FFC400, black, white)
- **Animations:** GSAP context management with cleanup
- **State Management:** Centralized in `api.js`, `utils.js`, `app.js`

### Backend Structure
- **Framework:** Express 4 + SQLite (node:sqlite)
- **Security:** Helmet, JWT auth, rate limiting, CORS (production gated)
- **AI Integration:** Orchestrator pattern with 4 specialist agents + LLM
- **Tools:** 15 deterministic tools with fallback mechanism

### Database
- **Type:** SQLite with WAL pragma for concurrency
- **Indexes:** Notifications, project_files, projects(status), approvals, analysis_results
- **Transactions:** Helper function for multi-write operations

---

## Notable Connections

### Deterministic Tool Library Pattern
Tools are registered in `backend/src/ai/tools.js`, called via orchestrator, with circuit breaker fallback to deterministic calculations when LLM fails.

### Human-in-the-Loop Flow
Approval system requires multi-stage validation (budget → safety → quality) before proceeding to AI analysis.

### Circuit Breaker Architecture
LLM client has timeout handling; if one agent fails, subsequent agents switch to deterministic mode (`llmDisabled = true`).

---

## Knowledge Gaps

### 33 Isolated Nodes (Weakly Connected)
These nodes have ≤1 connection, suggesting:
- Possible missing edges in documentation
- Undocumented components
- Standalone utilities not yet integrated

**Examples:**
- `Definition of Done Checklist`
- `Next Development Priorities`
- `Secret & Security Rules`
- `Common Error Codes`

### Recommendations
1. **Review documentation gaps** - Map isolated nodes to their intended connections
2. **Consolidate weak communities** - Consider refactoring `qs()`, `UI/UX Prototype Screens`, `GSAP Core Runtime` for better cohesion
3. **Bridge documentation** - Ensure `AGENTS.md` and other handoff docs are linked to relevant code

---

## Files Generated

```
graphify-out/
├── graph.json           # Raw graph data (875 nodes, 2210 edges)
├── graph.html           # Interactive visualization
├── GRAPH_REPORT.md      # This analysis report
├── .graphify_python     # Python interpreter used
├── graph.svg            # SVG export (embeds in Notion/GitHub)
├── graph.graphml        # Gephi/yEd import format
└── graph.json.backup    # Backup of original graph
```

---

## Next Steps

1. **Explore specific questions** using `graphify query` (e.g., "How does the AI analysis flow work?")
2. **Address knowledge gaps** by investigating isolated nodes
3. **Consider refactoring** weakly cohesive communities
4. **Update handoff documentation** with graph findings

---

## Command Reference

```bash
# Rebuild graph
graphify update .

# Re-cluster communities
graphify cluster-only .

# Query specific relationships
graphify query "How does the AI analysis pipeline work?"

# Trace call paths
graphify chain "initDb" "seed"

# Find dependencies
graphify importers "src/main.ts"
```

---

**Graph Status:** ✅ Complete and ready for exploration  
**Visualize:** Open `graphify-out/graph.html` in a browser  
**Explore:** Use `graphify query` to ask questions about the codebase
