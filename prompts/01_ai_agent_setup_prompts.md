# PROMPT TAHAP 1: AI AGENT SETUP & CONFIGURATION

## 🎯 GOAL
Menyiapkan AI agent yang sesuai dengan tema kompetisi **"Agentic Era: Human-AI Collaboration in the Digital Economy"** dengan fokus pada:
- **Tool Calling / Action Execution**
- **Reasoning & Task Decomposition**
- **Human-in-the-Loop**
- **Beyond Text Generation** (bukan chatbot sederhana)

## 📋 KETENTUAN KOMPETISI

### Yang WAJIB Ada:
1. ✅ **Tool Calling** - Agen harus memanggil API eksternal/internal
2. ✅ **Action Execution** - Agen dapat eksekusi aksi (database query, file ops, webhook)
3. ✅ **Reasoning** - Agen dapat memecah tugas kompleks menjadi sub-tasks
4. ✅ **Human-in-the-Loop** - Ada approval gate untuk keputusan kritis
5. ✅ **NOT Chatbot Sederhana** - Harus ada proses komputasi atau aksi sistem

## 🏗️ ARCHITECTURE AGENT SYSTEM

### System Design:
```
┌─────────────────────────────────────────────────────────────┐
│                    USER INTERFACE                           │
│  (Frontend baru yang Anda buat, bukan referensi lama)      │
└──────────────────────┬──────────────────────────────────────┘
                       │ HTTP/API Calls
                       ▼
┌─────────────────────────────────────────────────────────────┐
│                   ORCHESTRATOR AGENT                        │
│  - Receives user request                                     │
│  - Decomposes into sub-tasks                                 │
│  - Assigns to specialized agents                             │
│  - Aggregates results                                        │
└──────────────────────┬──────────────────────────────────────┘
                       │
          ┌────────────┴────────────┐
          ▼                         ▼
┌──────────────────┐      ┌──────────────────┐
│ HOUSE PLANNING   │      │  COST ESTIMATION │
│   AGENT          │      │   AGENT          │
│ - Zoning analysis│      │ - Material cost  │
│ - Layout gen     │      │ - Labor cost     │
└──────────────────┘      └──────────────────┘
          │                         │
          ▼                         ▼
┌──────────────────┐      ┌──────────────────┐
│ BUDGET OPTIMIZATION│  │  QUALITY ASSURANCE │
│   AGENT          │      │   AGENT          │
│ - Savings calc   │      │ - Compliance check│
│ - Alternatives   │      │ - Final review   │
└──────────────────┘      └──────────────────┘
          │                         │
          └──────────┬──────────────┘
                     ▼
          ┌──────────────────┐
          │ HUMAN-IN-THE-LOOP│
          │   APPROVAL GATE  │
          └──────────────────┘
                     │
                     ▼
          ┌──────────────────┐
          │ FINAL OUTPUT     │
          └──────────────────┘
```

## 🤖 AI MODEL CONFIGURATION

### Recommended Setup:
```python
# options.py
import os
from langchain_openai import ChatOpenAI
from langchain_core.tools import tool

# AI API Configuration
AI_API_KEY = os.getenv("OPENAI_API_KEY")  # or GOOGLE_API_KEY
MODEL_NAME = "gpt-4-turbo"  # or "gemini-pro"

# Cost tracking
AI_API_COST_PER_TOKEN = 0.000003  # $3 per 1M tokens input
AI_API_COST_PER_OUTPUT = 0.00001  # $10 per 1M tokens output
```

## 🔧 TOOL DEFINITIONS (Yang Harus Diimplementasikan)

### House Planning Agent Tools:
```python
from langchain_core.tools import tool

@tool("calculateArea")
async def calculate_area(length: float, width: float) -> dict:
    """Calculate building area in square meters"""
    area = length * width
    return {"area": area, "unit": "m²"}

@tool("checkZoningRules")
async def check_zoning_rules(land_dimensions: dict) -> dict:
    """Check zoning feasibility based on regulations"""
    # Check building percentage, setbacks, coverage ratio
    # Return feasibility score and recommendations
    pass

@tool("generateLayout")
async def generate_layout(land_area: float, building_requirements: dict) -> list:
    """Generate multiple layout alternatives"""
    # Return 3+ alternative layouts with pros/cons
    pass

@tool("optimizeSpace")
async def optimize_space(layout: dict) -> dict:
    """Optimize space utilization"""
    # Suggest improvements
    pass
```

### Cost Estimation Agent Tools:
```python
@tool("lookupMaterialPrice")
async def lookup_material_price(material: str, location: str) -> dict:
    """Get current material prices"""
    # Query database or API
    # Return price per unit
    pass

@tool("calculateMaterialQuantity")
async def calculate_material_quantity(specs: dict) -> float:
    """Calculate required material quantities"""
    # Based on building specs
    pass

@tool("estimateLaborCost")
async def estimate_labor_cost(work_type: str, duration_days: int) -> float:
    """Estimate labor costs"""
    # Based on location and work complexity
    pass

@tool("applyInflation")
async def apply_inflation(base_price: float, months_ahead: int) -> float:
    """Apply inflation to future prices"""
    # Estimate price increase
    pass
```

### Budget Optimization Agent Tools:
```python
@tool("compareSupplierPrices")
async def compare_supplier_prices(material: str) -> list:
    """Compare prices from multiple suppliers"""
    # Return comparison with recommendations
    pass

@tool("identifyCostSavings")
async def identify_savings(estimate: dict) -> list:
    """Identify areas for cost optimization"""
    # Suggest cheaper alternatives
    pass

@tool("calculateROI")
async def calculate_roi(investment: float, expected_savings: float) -> dict:
    """Calculate return on investment"""
    # Return ROI metrics
    pass
```

### Quality Assurance Agent Tools:
```python
@tool("validateSpecifications")
async def validate_specifications(building_specs: dict) -> list:
    """Validate against building codes"""
    # Return compliance issues
    pass

@tool("checkRegulatoryCompliance")
async def check_compliance(location: str, building_type: str) -> dict:
    """Check regulatory compliance"""
    # Return compliance status
    pass

@tool("generateInspectionReport")
async def generate_inspection_report(finding_list: list) -> dict:
    """Generate formal inspection report"""
    # Return structured report
    pass
```

## 🎮 HUMAN-IN-THE-LOOP IMPLEMENTATION

### Approval Gate Pattern:
```python
class HumanInTheLoop:
    def __init__(self, critical_decisions: list):
        self.critical_decisions = critical_decisions
    
    async def execute_with_approval(self, context, analysis_result):
        """Execute agent task with human approval gates"""
        
        # Step 1: Identify critical decisions
        critical_items = self.identify_critical_decisions(analysis_result)
        
        # Step 2: Request user approval for each critical decision
        for decision in critical_items:
            options = self.prepare_approval_options(decision)
            approved = await self.request_user_approval(
                context, 
                decision, 
                options
            )
            
            if not approved:
                return await self.handle_rejection(
                    context, 
                    decision, 
                    analysis_result
                )
        
        # Step 3: Execute with approval
        return await self.agent.execute_with_approved_actions(context)
    
    def identify_critical_decisions(self, analysis: dict) -> list:
        """Identify decisions requiring human approval"""
        critical = []
        
        if "budget_over_limit" in analysis:
            critical.append({
                "type": "budget_approval",
                "title": "Budget exceeds limit",
                "options": ["Approve with higher budget", "Adjust requirements", "Reject"]
            })
        
        if "structural_concern" in analysis:
            critical.append({
                "type": "safety_approval",
                "title": "Structural safety concern",
                "options": ["Approve with modifications", "Require engineer review", "Reject"]
            })
        
        return critical
```

## 📊 AGENT STATE MANAGEMENT

### Agent Status Types:
```python
AGENT_STATUS = {
    "idle": "Agent is ready for request",
    "running": "Agent is processing task",
    "waiting_approval": "Agent waiting for human approval",
    "completed": "Agent task completed successfully",
    "failed": "Agent task failed, requires intervention",
    "error": "Agent encountered an error"
}

AGENT_PROGRESS = {
    "collecting_input": "Collecting user input data",
    "analyzing": "Analyzing data and running tools",
    "generating_alternatives": "Generating alternatives/options",
    "requesting_approval": "Waiting for human approval",
    "executing_decisions": "Executing approved decisions",
    "compiling_results": "Compiling final results"
}
```

## 📈 COST TRACKING & OPTIMIZATION

### Cost Monitoring:
```python
class AgentCostTracker:
    def __init__(self):
        self.total_tokens = 0
        self.total_cost = 0.0
        self.agent_costs = {}
    
    async def track_agent_call(self, agent_name: str, tokens: int, is_output: bool):
        """Track cost for each agent call"""
        token_cost = tokens * self.get_token_cost(is_output)
        self.total_tokens += tokens
        self.total_cost += token_cost
        
        if agent_name not in self.agent_costs:
            self.agent_costs[agent_name] = {"tokens": 0, "cost": 0.0}
        
        self.agent_costs[agent_name]["tokens"] += tokens
        self.agent_costs[agent_name]["cost"] += token_cost
    
    def get_token_cost(self, is_output: bool) -> float:
        """Get cost per token based on configuration"""
        if is_output:
            return 0.00001  # $10 per 1M tokens
        return 0.000003  # $3 per 1M tokens
```

## 🔌 DATABASE INTEGRATION

### Required Database Tables:
```sql
-- User Accounts
CREATE TABLE users (
    id SERIAL PRIMARY KEY,
    name VARCHAR(255),
    email VARCHAR(255) UNIQUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Project Data
CREATE TABLE projects (
    id SERIAL PRIMARY KEY,
    user_id INTEGER REFERENCES users(id),
    name VARCHAR(255),
    land_info JSONB,
    building_requirements JSONB,
    budget_limit INTEGER,
    status VARCHAR(50),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Agent Execution Logs
CREATE TABLE agent_executions (
    id SERIAL PRIMARY KEY,
    project_id INTEGER REFERENCES projects(id),
    agent_type VARCHAR(100),
    status VARCHAR(50),
    input_data JSONB,
    output_data JSONB,
    cost_tracking JSONB,
    human_approval_status VARCHAR(50),
    executed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Approval Records
CREATE TABLE approvals (
    id SERIAL PRIMARY KEY,
    execution_id INTEGER REFERENCES agent_executions(id),
    decision_type VARCHAR(100),
    selected_option VARCHAR(100),
    approved_by INTEGER REFERENCES users(id),
    approved_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    rejection_reason TEXT
);
```

## 🎯 DELIVERABLES (Yang Harus Dibuat)

### 1. **AI Agent Core** (Python/Node.js)
```
ai-agent-core/
├── agents/
│   ├── orchestrator.py
│   ├── house_planning.py
│   ├── cost_estimation.py
│   ├── budget_optimization.py
│   └── quality_assurance.py
├── tools/
│   └── tools.py          # Tool definitions
├── human_loop/
│   └── approval_gate.py  # Human-in-the-loop logic
├── cost_tracking/
│   └── tracker.py        # Cost monitoring
├── utils/
│   └── config.py         # AI API config
├── database.py           # DB connection
└── main.py               # Entry point
```

### 2. **API Interface**
```
api/
├── routes/
│   ├── /agents.py
│   ├── /projects.py
│   └── /approvals.py
├── services/
│   └── agent_service.py
└── server.py
```

### 3. **Documentation**
```
docs/
├── AGENT_ARCHITECTURE.md
├── TOOL_SPECS.md
├── HUMAN_IN_THE_LOOP.md
├── COST_TRACKING.md
└── API_REFERENCE.md
```

## ✅ ACCEPTANCE CRITERIA

- [ ] House Planning Agent dapat generate 3+ alternatif zonasi
- [ ] Cost Estimation Agent dapat menghitung RAB detail
- [ ] Budget Optimization Agent dapat berikan saran penghematan
- [ ] Quality Assurance Agent dapat validate & generate laporan
- [ ] Human-in-the-Loop approval gate berfungsi
- [ ] Tool calling untuk setiap agent terimplementasi
- [ ] Task decomposition bekerja dengan baik
- [ ] Cost tracking & monitoring aktif
- [ ] Agent logs ter-track di database
- [ ] Response time < 30 detik untuk analisis lengkap

## 🔮 NEXT STEPS

Setelah Tahap 1 selesai, lanjut ke:
- **TAHAP 2: FRONTEND DEVELOPMENT** (Buat dari nol, tidak pakai referensi lama)
- **TAHAP 3: BACKEND API** (Connect AI agents with frontend)
- **TAHAP 4: TESTING & QA**
- **TAHAP 5: DEPLOYMENT**
- **TAHAP 6: COMPETITION ARTIFACTS** (Proposal, Poster, Video, Pitch Deck)

## 📝 PENTING

- **Frontend** dibuat dari nol sesuai design yang Anda inginkan
- **AI Agent** adalah komponen inti yang harus memiliki tool calling & human-in-the-loop
- **Live Demo** wajib menampilkan agent execution yang nyata (bukan rekaman)
- **Tool Execution** harus terlihat (API calls, database queries, file ops)

Apakah Anda siap memulai implementasi Tahap 1 (AI Agent Setup)? Atau ada yang ingin disesuaikan terlebih dahulu? 🤖
