# PROMPT TAHAP 3: AI AGENT INTEGRATION

## 🎯 GOAL
Membangun integrasi AI agents yang sesuai dengan tema kompetisi "Agentic Era: Human-AI Collaboration in the Digital Economy" dengan fitur:
- **Tool Calling / Action Execution**
- **Reasoning & Task Decomposition**
- **Human-in-the-Loop**
- **Beyond Text Generation**

## 📋 KETENTUAN KOMPETISI (dari software-development.pdf)

### Yang WAJIB Ada:
1. ✅ **Tool Calling** - Agen harus memanggil API eksternal/internal
2. ✅ **Action Execution** - Agen dapat eksekusi aksi (database query, file ops, webhook)
3. ✅ **Reasoning** - Agen dapat memecah tugas kompleks menjadi sub-tasks
4. ✅ **Human-in-the-Loop** - Ada approval gate untuk keputusan kritis
5. ✅ **NOT Chatbot Sederhana** - Harus ada proses komputasi atau aksi sistem

## 🏗️ ARCHITECTURE: AGENT FRAMEWORK

### Agent Orchestration Pattern:
```
User Request → Orchestrator Agent → Task Decomposition → 
Parallel/Sequential Agents → Human-in-the-Loop Gate → 
Execution → Results Aggregation → Response
```

### Agent Types:

#### 1. **House Planning Agent** (Zonasi & Tata Ruang)
**Tools Required:**
- `calculateArea()` - Hitung luas lahan/bangunan
- `checkZoningRules()` - Cek aturan zonasi
- `generateLayout()` - Generate layout alternatif
- `optimization()` - Optimasi tata ruang

**Human-in-the-Loop:**
- User approve layout sebelum finalisasi
- User dapat request revisi

**Output:**
```json
{
  "zonations": [
    {
      "id": "zone-1",
      "name": "Taman Depan",
      "area": "24 m²",
      "suitability": 0.92,
      "recommendations": []
    }
  ],
  "phases": ["struktur", "fasing", "finishing"],
  "confidence": 0.95
}
```

#### 2. **Cost Estimation Agent** (Estimasi RAB)
**Tools Required:**
- `lookupMaterialPrices()` - Query harga material dari API/database
- `calculateMaterialQuantities()` - Kuantitas material
- `estimateLaborCosts()` - Estimasi biaya tenaga kerja
- `applyInflation()` - Terapkan inflasi harga

**Human-in-the-Loop:**
- User review dan approve budget estimate
- User dapat adjust material choices

**Output:**
```json
{
  "total_estimate": 450000000,
  "breakdown": {
    "structure": 150000000,
    "finishing": 200000000,
    "landscaping": 50000000,
    "contingency": 50000000
  },
  "items": [
    {
      "item": "Beton Ready Mix",
      "quantity": "20 m³",
      "unit_price": 350000,
      "total": 7000000
    }
  ]
}
```

#### 3. **Budget Optimization Agent** (Efisiensi Anggaran)
**Tools Required:**
- `compareSupplierPrices()` - Bandingkan harga supplier
- `identifyWasteAreas()` - Identifikasi area pemborosan
- `suggestAlternatives()` - Saran alternatif material/metode
- `calculateSavings()` - Hitung potensi penghematan

**Human-in-the-Loop:**
- User approve optimization suggestions
- User dapat reject dan request manual review

**Output:**
```json
{
  "potential_savings": 18500000,
  "suggestions": [
    {
      "area": "Concrete Mix",
      "original": "Beton Grade 30",
      "optimized": "Beton Grade 25",
      "savings": 8500000,
      "reason": "Kualifikasi struktur cukup dengan Grade 25"
    }
  ]
}
```

#### 4. **Quality Assurance Agent** (Pemeriksaan Kualitas)
**Tools Required:**
- `validateSpecifications()` - Validasi spesifikasi
- `checkCompliance()` - Cek kepatuhan regulasi
- `generateInspectionReport()` - Generate laporan pemeriksaan
- `riskAssessment()` - Analisis risiko

**Human-in-the-Loop:**
- Final approval sebelum project selesai
- User dapat request re-inspection

**Output:**
```json
{
  "compliance_status": "PASSED",
  "issues": [],
  "recommendations": [
    "Tambahkan ventilasi tambahan di ruang tamu",
    "Perkuat pondasi di area lembab"
  ],
  "estimated_completion": "2027-04-15",
  "quality_score": 0.94
}
```

## 🤖 AI MODEL INTEGRATION

### Recommended AI Models:
```python
# Option 1: OpenAI API
from openai import OpenAI
client = OpenAI(api_key=os.getenv("OPENAI_API_KEY"))

# Option 2: Google Gemini
from google import genai
client = genai.Client(api_key=os.getenv("GOOGLE_API_KEY"))

# Option 3: LangChain (orchestration)
from langchain.agents import AgentType
agent_type = AgentType.OPENAI_FUNCTIONS
```

### System Prompt Template:
```python
SYSTEM_PROMPT = """Anda adalah {agent_name}, asisten ahli di bidang {domain}.

Tugas utama Anda:
1. {primary_task}
2. {secondary_task}
3. {specialty_task}

Aturan:
- Selalu berikan penjelasan lengkap dengan reasoning
- Tampilkan langkah-langkah yang Anda lakukan
- Jika ada data yang tidak cukup, minta klarifikasi ke user
- Untuk keputusan kritis, berikan opsi dan minta approval user (Human-in-the-Loop)

Format output:
{output_format}

Dimulai dengan: Analisis input berikut..."""
```

## 🔧 TOOL DEFINITIONS

### House Planning Agent Tools:
```javascript
{
  "tools": [
    {
      "name": "calculateBuildingArea",
      "description": "Hitung luas bangunan berdasarkan dimensi",
      "parameters": {
        "length": { "type": "number", "description": "Panjang (meter)" },
        "width": { "type": "number", "description": "Lebar (meter)" }
      },
      "output": { "type": "number", "description": "Luas (m²)" }
    },
    {
      "name": "checkZoningFeasibility",
      "description": "Cek kelayakan tata ruang berdasarkan peraturan",
      "parameters": {
        "land_dimensions": { "type": "object" },
        "building_requirements": { "type": "object" }
      },
      "output": { "type": "object", "description": "Feasibility score & recommendations" }
    }
  ]
}
```

### Cost Estimation Agent Tools:
```javascript
{
  "tools": [
    {
      "name": "lookupMaterialPrice",
      "description": "Cari harga material berdasarkan jenis dan lokasi",
      "parameters": {
        "material_type": { "type": "string" },
        "location": { "type": "string" },
        "quantity": { "type": "number" }
      },
      "output": { "type": "number", "description": "Harga per unit" }
    },
    {
      "name": "calculateLaborCost",
      "description": "Hitung biaya tenaga kerja untuk pekerjaan tertentu",
      "parameters": {
        "work_type": { "type": "string" },
        "duration_days": { "type": "number" },
        "location": { "type": "string" }
      },
      "output": { "type": "number", "description": "Total biaya tenaga kerja" }
    }
  ]
}
```

## 🎮 HUMAN-IN-THE-LOOP IMPLEMENTATION

### Approval Gate Pattern:
```python
class HumanInTheLoop:
    def __init__(self, agent, critical_decisions):
        self.agent = agent
        self.critical_decisions = critical_decisions
    
    async def execute_with_approval(self, context):
        # Step 1: Generate analysis
        analysis = await self.agent.execute(context)
        
        # Step 2: Identify critical decisions
        critical_items = self.agent.identify_critical_decisions(analysis)
        
        # Step 3: Request user approval
        for decision in critical_items:
            approved = await self.request_user_approval(
                context, 
                decision, 
                analysis
            )
            
            if not approved:
                return await self.handle_rejection(context, decision)
        
        # Step 4: Execute with approval
        return await self.agent.execute_with_approval(context)
```

### UI for Human-in-the-Loop:
```javascript
// Approval modal
const ApprovalModal = {
  open: (decision, options, context) => {
    // Show modal with:
    // - Decision summary
    // - Options to choose from
    // - Context/rationale for each option
    // - User confirmation
  },
  
  process: async (decision, selectedOption) => {
    // Execute selected option
    // Log approval
    // Continue workflow
  }
};
```

## 📊 AGENT STATE MANAGEMENT

### Agent Status:
```javascript
const AGENT_STATUS = {
  IDLE: 'idle',
  RUNNING: 'running',
  PAUSED: 'paused',
  WAITING_APPROVAL: 'waiting_approval',
  COMPLETED: 'completed',
  FAILED: 'failed'
};
```

### Agent Progress Tracking:
```javascript
const agentProgress = {
  id: 1,
  name: "House Planning Agent",
  status: AGENT_STATUS.RUNNING,
  progress: 0, // 0-100
  steps: [
    { id: 1, name: "Collect input data", status: "completed" },
    { id: 2, name: "Run zoning analysis", status: "running" },
    { id: 3, name: "Generate alternatives", status: "pending" },
    { id: 4, name: "User approval", status: "pending" }
  ],
  logs: [
    { timestamp: "2026-12-09T10:00:00Z", level: "info", message: "Starting analysis" },
    { timestamp: "2026-12-09T10:01:00Z", level: "info", message: "Zoning analysis in progress" }
  ]
};
```

## 🔌 EXTERNAL API INTEGRATIONS

### Example: Material Price API
```javascript
async function fetchMaterialPrice(material, location) {
  const response = await fetch(
    `https://api.supplier.example.com/materials?material=${material}&location=${location}`
  );
  const data = await response.json();
  return data.prices;
}
```

### Example: Database Query Agent
```python
class DatabaseAgent:
    async def query_materials(self, filters):
        # Connect to database
        # Query with filters
        # Return results
        pass
```

## ✅ ACCEPTANCE CRITERIA

- [ ] House Planning Agent dapat generate 3+ alternatif zonasi
- [ ] Cost Estimation Agent dapat menghitung RAB dengan detail
- [ ] Budget Optimization Agent dapat memberikan saran penghematan
- [ ] Quality Assurance Agent dapat validate dan generate laporan
- [ ] Human-in-the-Loop approval gate berfungsi
- [ ] Tool calling untuk setiap agent
- [ ] Task decomposition bekerja dengan baik
- [ ] Agent dapat handle errors gracefully
- [ ] Agent logs ter-track dengan baik
- [ ] Performance: Analisis selesai dalam < 30 detik

## 🎯 COMPETITION REQUIREMENTS CHECKLIST

[ ] ✅ **Tool Calling** - Semua agents menggunakan tools
[ ] ✅ **Action Execution** - Agents dapat eksekusi aksi (API calls, DB queries)
[ ] ✅ **Reasoning** - Agents dapat breakdown tugas kompleks
[ ] ✅ **Human-in-the-Loop** - Ada approval gates untuk keputusan kritis
[ ] ✅ **Beyond Chatbot** - Bukan sekadar tanya-jawab, ada aksi nyata
[ ] ✅ **Live Demo** - Semua agents dapat didemonstrasikan secara live

## 📝 NEXT STEPS

Setelah AI Agent Integration selesai, lanjut ke:
- **TAHAP 4: TESTING & QA**
- **TAHAP 5: DEPLOYMENT**
- **TAHAP 6: FINAL PREPARATION** (Pitch Deck, Poster, Video Demo)

**Pertanyaan untuk Anda:**
1. AI Model mana yang ingin digunakan? (OpenAI, Gemini, atau lain?)
2. Apakah butuh external API untuk material prices atau lainnya?
3. Apakah ada specific tools yang harus diimplementasikan?
4. Budget untuk AI API calls? (OpenAI ~$0.01-0.05 per request)

Mari kita rancang integrasi AI agents dengan detail! 🤖✨
