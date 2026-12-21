import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { applyShadeTokens } from "./theme";
import App from "./App";
import ErrorBoundary from "./components/ErrorBoundary";
import "./styles.css";

// Theme-aware from first paint: honor the saved mode (boot-theme.js
// already resolved it pre-body); defaulting to "system" here flipped
// explicit-light users on dark systems to a black loader page.
applyShadeTokens(
  document.documentElement,
  (() => {
    try {
      const saved = localStorage.getItem("starfall.themeMode");
      return saved === "light" || saved === "dark" ? saved : "system";
    } catch {
      return "system";
    }
  })(),
);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
