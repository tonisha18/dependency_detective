# Dependency Detective

A static code analysis tool that visualizes software dependencies and identifies the potential impact of code changes.

### Features
- GitHub repository and ZIP import.
- JavaScript and TypeScript dependency analysis.
- Interactive dependency graph.
- Direct and indirect dependency detection.
- Circular dependency detection.
- Change impact analysis.
- File inspection and repository statistics.

### Tech Stack
- Frontend: React, TypeScript, Tailwind CSS
- Backend: Python, FastAPI
- Parsing: Babel AST
- Graph Analysis: NetworkX
- Visualization: React Flow

### Setup

**Frontend**
```bash
cd frontend
npm install
npm run dev
```

**Backend**
```bash
cd backend
python -m venv venv
venv\Scripts\activate
pip install -r requirements.txt
uvicorn main:app --reload
```

### Scope
Supports static dependency analysis of JavaScript and TypeScript projects. Imported source code is never executed.