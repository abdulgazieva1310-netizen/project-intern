import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import App from "./App";
import PublicVacancyBrowser from "./PublicVacancyBrowser";
import "./style.css";

const path = window.location.pathname;
const isPublicBrowsePath = /^\/vacancies\/?$/.test(path)
  || /^\/vacancies\/\d+\/?$/.test(path)
  || /^\/applications(?:\/\d+)?\/?$/.test(path)
  || /^\/companies\/\d+\/?$/.test(path);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {isPublicBrowsePath ? <PublicVacancyBrowser /> : <App />}
  </StrictMode>,
);
