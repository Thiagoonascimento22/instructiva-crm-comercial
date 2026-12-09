import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';
import { ProvedorToast } from './util';

// O roteador (basename /ia) fica no App
createRoot(document.getElementById('root')!).render(
  <StrictMode><ProvedorToast><App /></ProvedorToast></StrictMode>,
);
