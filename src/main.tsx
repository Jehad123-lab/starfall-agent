import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { applyShadeTokens } from "./theme";
import App from "./App";
import ErrorBoundary from "./components/ErrorBoundary";
import "./styles.css";

applyShadeTokens();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
