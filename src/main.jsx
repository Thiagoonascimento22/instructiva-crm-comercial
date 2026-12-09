import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import "./styles.css";
import "./v2.css"; // visual da versão 2.0 (vem depois e sobrescreve o antigo)
import "./v25.css"; // v2.5: menu grafite, caixa de entrada repaginada, busca nas mensagens
import "./eng.css"; // v3.1: Engenharia de Vendas
import "./tema-clara.css"; // v3.2: visual da Clara (índigo + menu azul-noite)

createRoot(document.getElementById("root")).render(<App />);
