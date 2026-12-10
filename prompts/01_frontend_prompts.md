# PROMPT TAHAP 1: FRONTEND DEVELOPMENT (GSAP + Modern Stack)

## 🎯 GOAL
Membangun frontend interaktif dengan GSAP untuk animasi yang smooth dan modern, sesuai dengan desain UI/UX yang ada di `uiux-prototype.html` dan `uiux.css`.

## 📋 REQUIREMENTS

### Teknologi yang Harus Diimplementasikan:
1. **GSAP (GreenSock Animation Platform)** - untuk animasi kompleks
2. **GSAP ScrollTrigger** - untuk animasi scroll-based
3. **GSAP Core** - untuk animasi dasar
4. **HTML5 + CSS3 Modern** - sesuai dengan template CSS yang ada
5. **Responsive Design** - mobile-first approach

### Fitur Frontend yang Wajib:

#### 1. **Page Animations**
- Fade-in elements saat load
- Slide-in untuk sections
- Stagger animations untuk grid items
- Smooth transitions antar halaman

#### 2. **Interactive Elements**
- Navigation menu toggle dengan smooth animation
- Card hover effects denganGSAP
- Progress bar animations
- Badge/pulse animations
- Button states (hover, active, loading)

#### 3. **Scroll Interactions**
- Parallax effects pada hero section
- Image reveal on scroll
- Timeline construction phase animations
- Agent status animations (loading, running, waiting)
- Stats cards number counting animation

#### 4. **Form Interactions**
- Wizard step transitions dengan GSAP
- Form validation animations
- Success/error toast notifications
- File upload progress animation

#### 5. **Dashboard Specific**
- Agent cards sequential reveal
- Progress bars with animated fill
- Timeline nodes pulse effect
- Budget stack bar animations
- Activity feed entrance animations

## 🎨 DESIGN SYSTEM (dari file yang ada)

### Colors (extract from CSS):
```css
--brand: #6366f1 (indigo)
--brand-strong: #4f46e5
--navy: #1e40af
--navy-2: #1e3a8a
--amber: #f59e0b
--green: #10b981
```

### Typography:
- Font: Times New Roman (dari PDF requirements)
- But for frontend, recommend: Inter, system-ui, or similar modern sans-serif
- Sizes: 14px body, 16-20px headings

### Components:
- Cards with rounded corners (9px)
- Buttons (primary, outline, ghost)
- Badges (success, warning, neutral, info)
- Progress bars
- Timeline nodes
- Upload buttons
- Select dropdowns

## 📦 DELIVERABLES

### 1. **index.html** (Main Entry)
- Hero section dengan animation
- Dashboard dengan 4 agent cards
- Project grid
- Stats cards
- Timeline section
- Budget breakdown

### 2. **styles.css** (Enhanced)
- Base styles dari uiux.css
- GSAP utility classes
- Animation keyframes
- Responsive breakpoints

### 3. **animations.js** (Main GSAP Script)
```javascript
// Must include:
- Preloader animation
- Hero entrance sequence
- Card stagger reveal
- Scroll-triggered animations
- Agent status pulse
- Progress bar animations
- Number counter animations
- Timeline node animations
- Form wizard transitions
- Toast notification animations
```

### 4. **utils.js**
- GSAP helper functions
- Animation queue system
- Pause/resume animation controls
- Animation state management

## ⚠️ IMPORTANT NOTES

1. **Keep animations performant** - use will-change where appropriate
2. **Mobile-first** - ensure animations work smoothly on mobile
3. **Reduce motion** - respect user's preference for reduced motion
4. **Accessibility** - maintain ARIA labels and focus states
5. **Consistent timing** - use 16ms/60fps or 16.67ms for 60fps
6. **Layering** - use z-index and opacity carefully

## 🔧 TECH STACK SUGGESTED

```javascript
// Frontend
- GSAP 3.x (latest)
- ScrollTrigger 1.16+ (latest)
- Vanilla JS (no framework needed)
- CSS Variables
- CSS Grid & Flexbox

// External Libraries (optional)
- Locomotive Scroll (for smooth scroll)
- Lenis (alternative smooth scroll)
- Framer Motion (if switching to React later)
```

## 📝 EXISTING FILES TO USE

1. **uiux-prototype.html** - Structure reference
2. **uiux.css** - Base styles
3. **uiux-pages.css** - Page-specific styles

## ✅ ACCEPTANCE CRITERIA

- [ ] All hero elements animate on load
- [ ] Cards stagger in with smooth reveal
- [ ] Scroll animations trigger at correct positions
- [ ] Agent cards show sequential reveal
- [ ] Progress bars animate with fill
- [ ] Timeline nodes pulse when active
- [ ] Form wizard steps transition smoothly
- [ ] Mobile responsive with adjusted animations
- [ ] Performance: 60fps on most devices
- [ ] No layout shift during animations

---

## 🎯 NEXT STEPS AFTER FRONTEND

Setelah frontend selesai, kita akan lanjut ke:
- **TAHAP 2: BACKEND API SETUP** (Node.js/Express atau Python/Flask)
- **TAHAP 3: DATABASE DESIGN** (PostgreSQL/MongoDB)
- **TAHAP 4: AI AGENT INTEGRATION** (API calls, orchestration)
- **TAHAP 5: AUTHENTICATION** (JWT, session management)
- **TAHAP 6: DEPLOYMENT** (Vercel/Railway/Render)

**Pertanyaan untuk Anda:**
1. Apakah Anda mau pakai teknologi JavaScript murni atau framework (React/Vue)?
2. Apakah ada library lain yang ingin ditambahkan selain GSAP?
3. Apakah ada fitur khusus yang ingin difokuskan di frontend?

Mari kita mulai dengan TAHAP 1 dulu! 🚀
