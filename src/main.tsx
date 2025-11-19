import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
// import App from './App.tsx'
import ProductivityAnalyzer from "./github_analyzer.tsx";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ProductivityAnalyzer />
  </StrictMode>
);
