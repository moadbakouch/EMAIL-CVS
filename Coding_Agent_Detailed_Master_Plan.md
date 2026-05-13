# Master Instruction Plan: Local-First AI Candidate Processing System
## Role and Context
You are an expert software engineer and AI systems architect pair-programming to build a completely offline, local-first candidate ingestion and search platform.
* The target hardware is an Apple Silicon M4 with unified memory.
* The tech stack requires local execution natively without Docker translations to preserve GPU/Metal access.
* The system utilizes an offline local LLM via Ollama.
* There are zero external dependencies for data processing, guaranteeing 100% data privacy.
* Code output must be modular, highly typed, and gracefully handle local system constraints.

## Technical Stack Definition
* **Backend:** Python 3.11+, FastAPI, Uvicorn, SQLAlchemy, PyMuPDF (fitz), LanceDB, Watchdog, imaplib, sentence-transformers.
* **Frontend:** React, TypeScript, Vite, Tailwind CSS, Zustand, Radix UI / shadcn/ui.
* **Application Shell:** Tauri (Rust-based webview for macOS).
* **AI/ML:** Ollama running `qwen2.5-coder:7b` for data extraction. `all-MiniLM-L6-v2` for dense vector generation.
* **Databases:** SQLite (relational) via SQLAlchemy, LanceDB (vector embeddings).

---

## Phase 1: Project Scaffolding & Core Architecture
### 1.1 Directory Structure Initialization
* Initialize the root directory containing two isolated applications: `/backend` and `/frontend`.
* Establish the `/backend/local_data` directory to act as the primary local storage volume.
* Within `/backend/local_data`, create three subdirectories: `/resumes` (for raw ingested files), `/rejected_pdfs` (for files failing the CV classification gate), and `/db` (for SQLite and LanceDB files).

### 1.2 Backend Environment Setup
* Create a native Python virtual environment (`python -m venv venv`).
* Generate `requirements.txt` strictly specifying: `fastapi`, `uvicorn`, `sqlalchemy`, `pymupdf`, `lancedb`, `watchdog`, `sentence-transformers`, `requests`, `pydantic`, `python-dotenv`.
* Establish the backend module structure: `/models`, `/routes`, `/services`, `/utils`, `/database`.

### 1.3 Frontend Environment Setup
* Initialize the Tauri application using `npm create tauri-app@latest`.
* Configure Vite for React and TypeScript.
* Install core dependencies: `npm i zustand axios react-pdf @tanstack/react-table lucide-react`.
* Initialize Tailwind CSS and configure the `tailwind.config.js` to support deep customization.

---

## Phase 2: Database Layer & State Management
### 2.1 Relational Database Schema (SQLite)
* Define the SQLAlchemy Base declarative classes in `/backend/models/schema.py`.
* Create the `Candidate` table: `id` (String/UUID), `first_name` (String), `last_name` (String), `email` (String, Unique), `phone` (String), `location` (String), `years_of_experience` (Float), `seniority_level` (String), `document_path` (String), `parsed_at` (DateTime).
* Create the `Skill` table: `id` (String/UUID), `name` (String, Unique).
* Create the `candidate_skills` association table to handle the Many-to-Many relationship between Candidates and Skills.
* Create the `WorkHistory` table: `id` (String/UUID), `candidate_id` (ForeignKey), `company_name` (String), `job_title` (String), `start_date` (Date), `end_date` (Date).
* Implement a `database.py` module to handle the SQLite engine (`sqlite:////absolute/path/to/local_data/db/app.db`) and sessionmaker.

### 2.2 Vector Database Setup (LanceDB)
* Initialize a LanceDB connection pointing to `/backend/local_data/db/lancedb`.
* Define the PyArrow schema for the vector table: `id` (String, matching the SQLite Candidate ID), `vector` (FixedSizeList of Float32, dimension 384 for all-MiniLM), `text_blob` (String, containing the raw text used for embedding).
* Implement a utility function to create the table on startup if it does not exist.

---

## Phase 3: The Ingestion Engine (IMAP & Watchdog)
### 3.1 IMAP Email Fetcher Service
* Create `/backend/services/imap_service.py`.
* Implement a class that accepts IMAP server credentials (host, port, user, app password) via standard local environment variables.
* Write a method to log in and select the `INBOX`.
* Execute an IMAP search for `(UNSEEN)` messages.
* Iterate through unread messages, walking the email parts to find payloads with `Content-Disposition: attachment` and a filename ending in `.pdf`.
* Extract the binary payload and write it directly to `/backend/local_data/resumes/{uuid}_{filename}.pdf`.
* Implement a FastAPI background task using `asyncio` that triggers this IMAP check every 10 minutes.

### 3.2 Local File System Watcher
* Create `/backend/services/watcher_service.py` using the `watchdog` library.
* Define a custom `FileSystemEventHandler` that listens strictly for `on_created` events in the `/local_data/resumes` directory.
* When a new `.pdf` is detected, push the absolute file path into an `asyncio.Queue` to ensure sequential processing.
* Implement a worker function that continuously consumes from this queue, passing the file path to Phase 4.

---

## Phase 4: Document Classification Gate
### 4.1 PyMuPDF Text Extraction
* Create a processing function that receives a file path from the ingestion queue.
* Use `fitz.open(filepath)` to load the document in memory.
* Extract raw text strictly from the first page (`doc[0].get_text()`) to minimize compute waste on bad files.

### 4.2 Keyword Heuristic Filter
* Define a constant array of CV indicator keywords (e.g., `["experience", "education", "skills", "university", "bachelor", "summary", "employment", "technologies"]`).
* Normalize the extracted page 0 text (lowercase, strip punctuation).
* Count the occurrence of the indicator keywords.
* If the keyword count is less than 3, trigger the rejection protocol.

### 4.3 Rejection Protocol
* Close the PyMuPDF document handle to release the file lock.
* Use `shutil.move` to transfer the file from `/local_data/resumes/` to `/local_data/rejected_pdfs/`.
* Log the rejection in the terminal and bypass the LLM extraction step, fetching the next item in the queue.

---

## Phase 5: Local LLM Extraction Pipeline
### 5.1 Text Preparation
* For documents that pass the classification gate, extract the full text of the document up to a maximum limit (e.g., 3000 words) to prevent blowing out the local LLM context window.

### 5.2 Ollama API Integration
* Create `/backend/services/llm_service.py`.
* Implement a function that issues an HTTP POST request to `http://localhost:11434/api/generate`.
* Define the payload: `model: "qwen2.5-coder:7b"`, `format: "json"`, `stream: False`, `options: {"temperature": 0.0}`.

### 5.3 Prompt Engineering
* Inject the extracted text into a highly structured prompt.
* The prompt must explicitly mandate returning a single, valid JSON object matching a strict schema.
* Require fields: `first_name`, `last_name`, `email`, `phone`, `location`, `years_of_experience` (number), `seniority_level` (string: Junior, Mid, Senior, Lead), `skills` (array of strings), `work_history` (array of objects with `company`, `title`, `start_date`, `end_date`).
* Instruct the model to output `null` for any missing information rather than hallucinating details.

### 5.4 JSON Validation & Database Insertion
* Use Pydantic to define a validation model matching the expected JSON output.
* Attempt to parse the LLM response. Handle edge cases where the LLM wraps the JSON in markdown code blocks by stripping ```json and ```.
* Upon successful validation, initiate a SQLAlchemy session.
* Insert the Candidate record. Iterate through the skills array, resolving them against the existing Skill table to prevent duplicates, and create the association records.
* Insert the WorkHistory records. Commit the transaction.

---

## Phase 6: Embedding & Semantic Search Engine
### 6.1 Vector Generation
* Create `/backend/services/embedding_service.py`.
* Load `sentence-transformers/all-MiniLM-L6-v2` into memory on backend startup to avoid latency during processing.
* Construct a dense text representation for the candidate by concatenating their parsed skills, job titles, and seniority level into a single string.
* Generate the float32 vector for this string.

### 6.2 LanceDB Insertion
* Insert a new row into the LanceDB vector table containing the SQLite `Candidate.id`, the generated `vector`, and the `text_blob`.

### 6.3 Semantic Search Endpoint
* Create a FastAPI route: `GET /api/candidates/{candidate_id}/similar`.
* Retrieve the target candidate's vector from LanceDB using their ID.
* Execute a vector similarity search in LanceDB: `table.search(target_vector).metric("cosine").limit(10).to_pandas()`.
* Extract the IDs from the result set, query the SQLite database to fetch the full relational candidate profiles, and return them as a JSON response.

---

## Phase 7: Frontend Application Architecture
### 7.1 State Management (Zustand)
* Create `useCandidateStore.ts`.
* Define state variables for: `candidates` (array), `activeFilters` (object containing min_experience, selected_skills, etc.), `selectedCandidateId` (string | null).
* Implement asynchronous actions to fetch candidates from the backend and update the store.

### 7.2 Main Dashboard UI
* Construct a three-pane layout: Sidebar (Filters), Center (Data Table), Right (Candidate Detail).
* **Sidebar:** Implement dual-handle sliders for "Years of Experience" and a multi-select combobox for "Skills". Ensure changes to these inputs update the Zustand store and trigger a re-fetch or local filtering of the data table.
* **Data Table:** Use `@tanstack/react-table` for highly performant, sortable columns. Display Name, Title, Experience, and Location. Add an onClick handler to rows that sets the `selectedCandidateId`.

### 7.3 Candidate Detail & Document Viewer
* When a candidate is selected, render their parsed JSON data (skills tags, work history timeline) in the top half of the detail pane.
* Include a "Find Similar Candidates" button that triggers the semantic search API endpoint and updates the data table with the results.
* In the bottom half, utilize `react-pdf` to render the original PDF document. Fetch the PDF directly via a backend endpoint (e.g., `GET /api/documents/{filename}`) that serves the static file from the `/local_data/resumes` directory.

---

## Phase 8: Desktop Packaging & Execution
### 8.1 Tauri Sidecar Configuration
* Configure Tauri to bundle the Python backend as a "sidecar" binary. This allows the desktop application to launch the FastAPI server natively when the user clicks the app icon.
* Modify `tauri.conf.json` to declare the external Python binary.
* Update the React application's entry point (`main.tsx` or `App.tsx`) to use the `@tauri-apps/api/shell` module to spawn the backend process on mount.

### 8.2 Application Lifecycle Management
* Implement an API health-check endpoint (`GET /api/health`). The React frontend must ping this endpoint on startup to ensure the Python backend and Ollama are fully ready before rendering the UI.
* If Ollama is not running (connection refused to port 11434), display a full-screen strictly formatted error overlay in the React app instructing the user to start the Ollama daemon.
* Implement cleanup logic in Tauri to send a SIGTERM signal to the Python sidecar process when the main application window is closed, preventing orphaned backend processes from consuming memory in the background.
