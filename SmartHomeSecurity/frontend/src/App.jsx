import React, { useEffect } from 'react';
import { BrowserRouter as Router, Routes, Route } from 'react-router-dom';
import Sidebar from './components/Sidebar';
import Dashboard from './pages/Dashboard';
import Registration from './pages/Registration';
import VisitorLog from './pages/VisitorLog';
import Settings from './pages/Settings';
import { applyTheme, initThemeFromStorage } from './utils/theme';

initThemeFromStorage();

const App = () => {
  useEffect(() => {
    const syncTheme = async () => {
      try {
        const res = await fetch('http://localhost:8000/api/settings/');
        if (res.ok) {
          const data = await res.json();
          applyTheme(data.theme || 'Light');
        }
      } catch (_) {
        // Keep cached theme when backend is offline
      }
    };
    syncTheme();
  }, []);

  return (
    <Router>
      <div className="layout">
        <Sidebar />
        <main className="content-area">
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/register" element={<Registration />} />
            <Route path="/logs" element={<VisitorLog />} />
            <Route path="/settings" element={<Settings />} />
          </Routes>
        </main>
      </div>
    </Router>
  );
};

export default App;
