import React from "react";
import { createRoot } from "react-dom/client";
import "@openuidev/react-ui/styles/index.css";
import "./style.css";
import { ChatView } from "./chat/ChatView";

createRoot(document.getElementById("root")!).render(<React.StrictMode><ChatView /></React.StrictMode>);
