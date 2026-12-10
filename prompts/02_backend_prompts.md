# PROMPT TAHAP 2: BACKEND API DEVELOPMENT

## 🎯 GOAL
Membangun backend API untuk mengelola data proyek, users, dan integrasi dengan AI agents.

## 📋 REQUIREMENTS

### Teknologi yang Harus Diimplementasikan:
1. **Node.js + Express** ATAU **Python + Flask/FastAPI** (tanyakan pilihan Anda)
2. **Database**: PostgreSQL (recommended) atau MongoDB
3. **Authentication**: JWT (JSON Web Tokens)
4. **File Storage**: AWS S3, Firebase Storage, atau local storage
5. **API Documentation**: Swagger/OpenAPI

### API Endpoints yang Wajib Dibuat:

#### 1. **Authentication & Users**
```
POST   /api/auth/register    - Register user (siswa/mahasiswa)
POST   /api/auth/login       - Login user
POST   /api/auth/verify-status - Verify student/mahasiswa status
GET    /api/auth/me          - Get current user profile
PUT    /api/auth/profile     - Update user profile
POST   /api/auth/logout      - Logout user
```

#### 2. **Projects Management**
```
GET    /api/projects         - List all projects (with filters)
POST   /api/projects         - Create new project
GET    /api/projects/:id     - Get project details
PUT    /api/projects/:id     - Update project
DELETE /api/projects/:id     - Delete project
PATCH  /api/projects/:id/status - Update project status
```

#### 3. **Project Wizard Steps**
```
POST   /api/projects/:id/step1     - Save step 1 data (land info)
POST   /api/projects/:id/step2     - Save step 2 data (building info)
POST   /api/projects/:id/step3     - Save step 3 data (budget info)
POST   /api/projects/:id/step4     - Save step 4 data (review)
```

#### 4. **AI Agents & Analysis**
```
POST   /api/projects/:id/analyze    - Trigger AI analysis
GET    /api/projects/:id/analysis   - Get analysis results
POST   /api/projects/:id/analysis/re-run - Re-run analysis
GET    /api/projects/:id/agents     - Get agent status
```

#### 5. **Budget & RAB**
```
GET    /api/projects/:id/budget      - Get budget breakdown
POST   /api/projects/:id/budget/estimate - AI-generated estimate
POST   /api/projects/:id/budget/optimization - AI optimization
```

#### 6. **Timeline & Construction**
```
GET    /api/projects/:id/timeline    - Get construction timeline
POST   /api/projects/:id/timeline/update - Update progress
GET    /api/projects/:id/phases      - Get construction phases
```

#### 7. **Files & Documents**
```
POST   /api/projects/:id/upload      - Upload file (site plan, documents)
GET    /api/projects/:id/files       - List project files
DELETE /api/projects/:id/files/:file - Delete file
```

## 🗄️ DATABASE SCHEMA (PostgreSQL)

### Tables Required:

```sql
-- Users Table
CREATE TABLE users (
    id SERIAL PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    email VARCHAR(255) UNIQUE NOT NULL,
    student_id VARCHAR(100),
    institution VARCHAR(255),
    level VARCHAR(50), -- SMA/SMK/Mahasiswa
    is_verified BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Projects Table
CREATE TABLE projects (
    id SERIAL PRIMARY KEY,
    user_id INTEGER REFERENCES users(id),
    name VARCHAR(255) NOT NULL,
    location VARCHAR(255),
    status VARCHAR(50) DEFAULT 'draft', -- draft, in_progress, completed
    progress INTEGER DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Project Wizard Steps
CREATE TABLE project_steps (
    id SERIAL PRIMARY KEY,
    project_id INTEGER REFERENCES projects(id),
    step_number INTEGER NOT NULL CHECK (step_number BETWEEN 1 AND 4),
    data JSONB NOT NULL, -- Store wizard data
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Analysis Results
CREATE TABLE analysis_results (
    id SERIAL PRIMARY KEY,
    project_id INTEGER REFERENCES projects(id),
    status VARCHAR(50) DEFAULT 'pending',
    confidence_score DECIMAL(5,2),
    zonations JSONB,
    rab_estimate JSONB,
    timeline JSONB,
    optimization_suggestions JSONB,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    completed_at TIMESTAMP
);

-- AI Agents Status
CREATE TABLE agent_logs (
    id SERIAL PRIMARY KEY,
    project_id INTEGER REFERENCES projects(id),
    agent_name VARCHAR(255) NOT NULL,
    status VARCHAR(50),
    progress DECIMAL(5,2),
    output JSONB,
    executed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Files
CREATE TABLE project_files (
    id SERIAL PRIMARY KEY,
    project_id INTEGER REFERENCES projects(id),
    file_name VARCHAR(255),
    file_path VARCHAR(500),
    file_type VARCHAR(100),
    file_size INTEGER,
    uploaded_by INTEGER REFERENCES users(id),
    uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Notifications
CREATE TABLE notifications (
    id SERIAL PRIMARY KEY,
    user_id INTEGER REFERENCES users(id),
    title VARCHAR(255),
    message TEXT,
    is_read BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
```

## 🔐 AUTHENTICATION SYSTEM

### JWT Token Structure:
```json
{
  "header": {
    "alg": "HS256",
    "typ": "JWT"
  },
  "payload": {
    "userId": 1,
    "role": "user",
    "institution": "IPB University",
    "exp": 1703481600
  }
}
```

### Middleware Required:
- `authMiddleware` - Verify JWT token
- `isAdmin` - Check user permissions
- `uploadMiddleware` - Handle file uploads

## 📊 API RESPONSE FORMAT

### Success Response:
```json
{
  "success": true,
  "data": { ... },
  "message": "Operation successful",
  "timestamp": "2026-12-09T10:00:00Z"
}
```

### Error Response:
```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Invalid input data",
    "details": [
      {
        "field": "email",
        "message": "Invalid email format"
      }
    ]
  },
  "timestamp": "2026-12-09T10:00:00Z"
}
```

## 🛠️ IMPLEMENTATION DETAILS

### Project Structure:
```
backend/
├── src/
│   ├── controllers/
│   │   ├── authController.js
│   │   ├── projectController.js
│   │   ├── analysisController.js
│   │   └── fileController.js
│   ├── models/
│   │   ├── User.js
│   │   ├── Project.js
│   │   ├── Analysis.js
│   │   └── Agent.js
│   ├── routes/
│   │   ├── auth.js
│   │   ├── projects.js
│   │   └── analysis.js
│   ├── middleware/
│   │   ├── auth.js
│   │   ├── upload.js
│   │   └── validation.js
│   ├── services/
│   │   ├── aiService.js
│   │   ├── budgetService.js
│   │   ├── analysisService.js
│   │   └── notificationService.js
│   ├── utils/
│   │   ├── jwt.js
│   │   ├── fileUpload.js
│   │   └── validators.js
│   ├── config/
│   │   ├── database.js
│   │   ├── cloudinary.js
│   │   └── environment.js
│   └── server.js
├── .env
├── package.json
└── README.md
```

## 🔧 AI AGENT INTEGRATION

### Agent Types to Implement:
1. **House Planning Agent** - Zonasi & tata ruang
2. **Cost Estimation Agent** - Material & RAB
3. **Budget Optimization Agent** - Efisiensi anggaran
4. **Quality Assurance Agent** - Pemeriksaan hasil

### Agent API Contract:
```javascript
// Example: House Planning Agent
async function housePlanningAgent(projectData) {
  const landInfo = projectData.land;
  const buildingRequirements = projectData.building;
  
  const analysis = {
    zonations: [],
    recommendations: [],
    feasibility: {
      structural: false,
      budget: false,
      location: false
    }
  };
  
  return analysis;
}
```

## ⚠️ SECURITY CONSIDERATIONS

1. **Rate Limiting** - Prevent API abuse
2. **Input Validation** - Validate all inputs
3. **File Upload Security** - Validate file types and sizes
4. **SQL Injection Prevention** - Use parameterized queries
5. **XSS Prevention** - Sanitize user inputs
6. **CORS Configuration** - Allow frontend domains only

## 📝 EXISTING FILES TO USE

1. **uiux-prototype.html** - Understand frontend requirements
2. **software-development.pdf** - Understand competition requirements

## ✅ ACCEPTANCE CRITERIA

- [ ] All API endpoints working correctly
- [ ] Authentication system secure
- [ ] Database schema properly set up
- [ ] Error handling implemented
- [ ] API documentation complete (Swagger/OpenAPI)
- [ ] Rate limiting active
- [ ] Input validation working
- [ ] File upload system functional
- [ ] Performance: < 200ms for most endpoints
- [ ] Logging system in place

## 🔮 NEXT STEPS AFTER BACKEND

Setelah backend selesai, kita akan lanjut ke:
- **TAHAP 3: DATABASE IMPLEMENTATION** (migration & seeding)
- **TAHAP 4: AI AGENT INTEGRATION** (API calls to AI services)
- **TAHAP 5: AUTHENTICATION & USER MANAGEMENT**
- **TAHAP 6: TESTING & QA**
- **TAHAP 7: DEPLOYMENT**

**Pertanyaan untuk Anda:**
1. Backend pakai Node.js + Express atau Python + Flask/FastAPI?
2. Database PostgreSQL atau MongoDB?
3. Ada library atau package tertentu yang sudah installed?
4. Apakah butuh fitur tambahan selain endpoints di atas?

Mari kita diskusikan teknologi yang akan dipakai sebelum mulai coding! 💻
