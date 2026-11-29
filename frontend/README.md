# Recruitment and Workforce Management System — Frontend

React, Vite, Tailwind CSS, and JavaScript frontend for the existing Express API.

## Run locally

1. Start the backend on port `5000` (see `../backend/README.md`).
2. From this directory, run `npm install` and `npm run dev`.
The Vite development server proxies browser requests from `/api` to `http://localhost:5000`, avoiding local `localhost` versus `127.0.0.1` CORS mismatches.

If the backend uses another local address, create `.env.local` and set:

   ```env
   VITE_API_PROXY_TARGET=http://localhost:5001
   ```

For a production build served from a different origin than the API, set `VITE_API_URL` to the full API base URL (for example `https://api.example.com/api`) and allow the deployed frontend origin in backend `CLIENT_URL`.

The frontend sends the API bearer token and includes credentials for the backend's HTTP-only cookie.

## Connected features

The UI uses the existing `/api` endpoints for authentication and password changes, jobs, candidates, applications, interviews, departments, employees, attendance, leaves, dashboard statistics, and notifications. Navigation is role-aware, and API responses and errors are shown directly rather than replaced with sample records.

Candidate registration is available through the existing `/auth/register` endpoint. Employee and administrative accounts must already exist because the backend does not expose a user-provisioning or user-directory endpoint. The backend also has no reports endpoint or employee self-profile endpoint, so those screens are not presented as working features.
