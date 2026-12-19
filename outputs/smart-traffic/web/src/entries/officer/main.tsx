import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { I18nProvider } from '@/i18n';
import { App } from './App';
import '../../styles/index.css';

// index-officer.html chỉ chuyển hướng sang /officer của SPA; tệp này giữ lối vào tương thích.
createRoot(document.getElementById('root')!).render(
  <I18nProvider>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </I18nProvider>
);
