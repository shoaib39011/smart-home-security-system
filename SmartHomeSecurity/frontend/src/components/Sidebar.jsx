import React from 'react';
import { NavLink } from 'react-router-dom';
import { Shield, Home, UserPlus, List, Settings } from 'lucide-react';

const Sidebar = () => {
  return (
    <div className="sidebar">
      <h2><Shield size={24} /> SmartSecure</h2>
      <nav>
        <NavLink to="/" className={({isActive}) => `nav-link ${isActive ? 'active' : ''}`}>
          <Home size={20} /> Dashboard
        </NavLink>
        <NavLink to="/register" className={({isActive}) => `nav-link ${isActive ? 'active' : ''}`}>
          <UserPlus size={20} /> Register Face
        </NavLink>
        <NavLink to="/logs" className={({isActive}) => `nav-link ${isActive ? 'active' : ''}`}>
          <List size={20} /> Visitor Logs
        </NavLink>
        <NavLink to="/settings" className={({isActive}) => `nav-link ${isActive ? 'active' : ''}`}>
          <Settings size={20} /> Settings
        </NavLink>
      </nav>
    </div>
  );
};

export default Sidebar;
