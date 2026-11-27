import React, { useState, useEffect } from 'react';
import { Save, Camera, Database, Sliders, Cpu, Clock, CheckCircle2, KeyRound, Plus, Trash2, Eye, EyeOff, RefreshCw, AlertCircle } from 'lucide-react';

const Settings = () => {
  const [settings, setSettings] = useState({
    confidenceThreshold: 0.8,
    cameraIndex: 0,
    theme: 'Light',
    arduinoPort: 'AUTO',
    autoLockDuration: 5, // in seconds
    masterPin: '000000'
  });

  const [showMasterPin, setShowMasterPin] = useState(false);
  const [tempPins, setTempPins] = useState([]);
  const [newTempPin, setNewTempPin] = useState({
    label: '',
    pin: '',
    validMinutes: '60',
    maxUses: '1'
  });
  const [tempPinError, setTempPinError] = useState(null);
  const [isCreatingTempPin, setIsCreatingTempPin] = useState(false);
  const [saveError, setSaveError] = useState(null);

  const [presetDuration, setPresetDuration] = useState('5');
  const [customValue, setCustomValue] = useState(5);
  const [customUnit, setCustomUnit] = useState('seconds'); // 'seconds' | 'minutes'

  const [availablePorts, setAvailablePorts] = useState([]);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    // 1. Fetch system settings
    const fetchSettings = async () => {
      try {
        const res = await fetch('http://localhost:8000/api/settings/');
        if (res.ok) {
          const data = await res.json();
          const duration = data.auto_lock_duration || 5;
          setSettings(prev => ({
            ...prev,
            autoLockDuration: duration,
            confidenceThreshold: data.confidence_threshold ?? 0.8,
            cameraIndex: data.camera_index ?? 0,
            theme: data.theme || 'Dark',
            arduinoPort: data.arduino_port || 'AUTO',
            masterPin: data.master_pin || '000000'
          }));

          // Set preset selector
          const knownPresets = ['3', '5', '10', '15', '30', '60', '120', '300'];
          if (knownPresets.includes(String(duration))) {
            setPresetDuration(String(duration));
          } else {
            setPresetDuration('custom');
            if (duration >= 60 && duration % 60 === 0) {
              setCustomValue(duration / 60);
              setCustomUnit('minutes');
            } else {
              setCustomValue(duration);
              setCustomUnit('seconds');
            }
          }
        }
      } catch (err) {
        console.error("Failed to load settings", err);
      }
    };

    // 2. Fetch available Arduino serial ports
    const fetchPorts = async () => {
      try {
        const res = await fetch('http://localhost:8000/api/arduino/ports');
        if (res.ok) {
          const data = await res.json();
          setAvailablePorts(data.ports || []);
        }
      } catch (err) {
        console.error("Failed to fetch Arduino ports", err);
      }
    };

    const fetchTempPins = async () => {
      try {
        const res = await fetch('http://localhost:8000/api/settings/temp-pins');
        if (res.ok) {
          const data = await res.json();
          setTempPins(data.temp_pins || []);
        }
      } catch (err) {
        console.error("Failed to fetch temporary PINs", err);
      }
    };

    fetchSettings();
    fetchPorts();
    fetchTempPins();
  }, []);

  const refreshTempPins = async () => {
    try {
      const res = await fetch('http://localhost:8000/api/settings/temp-pins');
      if (res.ok) {
        const data = await res.json();
        setTempPins(data.temp_pins || []);
      }
    } catch (err) {
      console.error("Failed to refresh temporary PINs", err);
    }
  };

  const handleGenerateRandomPin = () => {
    const rand = String(Math.floor(100000 + Math.random() * 900000));
    setNewTempPin(prev => ({ ...prev, pin: rand }));
  };

  const handleCreateTempPin = async (e) => {
    e.preventDefault();
    setTempPinError(null);
    if (!newTempPin.label.trim()) {
      setTempPinError('Please enter a label (e.g. Guest, Delivery).');
      return;
    }
    setIsCreatingTempPin(true);
    try {
      const payload = {
        label: newTempPin.label.trim(),
        pin: newTempPin.pin.trim() || null,
        valid_minutes: newTempPin.validMinutes === 'never' ? null : parseInt(newTempPin.validMinutes, 10),
        max_uses: newTempPin.maxUses === 'unlimited' ? null : parseInt(newTempPin.maxUses, 10)
      };
      const res = await fetch('http://localhost:8000/api/settings/temp-pins', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (res.ok) {
        setNewTempPin({ label: '', pin: '', validMinutes: '60', maxUses: '1' });
        await refreshTempPins();
      } else {
        setTempPinError(data.detail || 'Failed to create temporary PIN.');
      }
    } catch (err) {
      setTempPinError('Error connecting to backend server.');
    } finally {
      setIsCreatingTempPin(false);
    }
  };

  const handleDeleteTempPin = async (id) => {
    try {
      const res = await fetch(`http://localhost:8000/api/settings/temp-pins/${id}`, {
        method: 'DELETE'
      });
      if (res.ok) {
        await refreshTempPins();
      }
    } catch (err) {
      console.error("Failed to delete temporary PIN", err);
    }
  };

  const handlePresetChange = (val) => {
    setPresetDuration(val);
    if (val !== 'custom') {
      const sec = parseInt(val, 10);
      setSettings(prev => ({ ...prev, autoLockDuration: sec }));
    } else {
      const multiplier = customUnit === 'minutes' ? 60 : 1;
      setSettings(prev => ({ ...prev, autoLockDuration: customValue * multiplier }));
    }
  };

  const handleCustomValueChange = (val) => {
    const num = Math.max(1, parseInt(val, 10) || 1);
    setCustomValue(num);
    const multiplier = customUnit === 'minutes' ? 60 : 1;
    setSettings(prev => ({ ...prev, autoLockDuration: num * multiplier }));
  };

  const handleCustomUnitChange = (unit) => {
    setCustomUnit(unit);
    const multiplier = unit === 'minutes' ? 60 : 1;
    setSettings(prev => ({ ...prev, autoLockDuration: customValue * multiplier }));
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setIsSaving(true);
    setSaveSuccess(false);
    setSaveError(null);

    try {
      const payload = {
        auto_lock_duration: settings.autoLockDuration,
        confidence_threshold: parseFloat(settings.confidenceThreshold),
        camera_index: parseInt(settings.cameraIndex, 10),
        arduino_port: settings.arduinoPort,
        theme: settings.theme,
        master_pin: settings.masterPin
      };

      const res = await fetch('http://localhost:8000/api/settings/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      const data = await res.json();
      if (res.ok) {
        setSaveSuccess(true);
        setTimeout(() => setSaveSuccess(false), 4000);
      } else {
        setSaveError(data.detail || 'Failed to save settings to backend.');
      }
    } catch (err) {
      console.error("Error saving settings", err);
      setSaveError('Error connecting to backend server.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div>
      <div className="page-header">
        <h1>Settings</h1>
        <p>Configure facial recognition parameters, auto-lock duration, and hardware preferences.</p>
      </div>

      <div className="glass-panel" style={{ maxWidth: '650px' }}>
        <form onSubmit={handleSave}>
          {saveSuccess && (
            <div style={{
              background: 'rgba(16, 185, 129, 0.15)',
              border: '1px solid rgba(16, 185, 129, 0.4)',
              color: 'var(--success-color)',
              padding: '0.75rem 1rem',
              borderRadius: '8px',
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem',
              marginBottom: '1.5rem',
              fontWeight: 600
            }}>
              <CheckCircle2 size={18} /> Settings saved successfully! Arduino auto-lock timer & Master PIN updated.
            </div>
          )}

          {saveError && (
            <div style={{
              background: 'rgba(239, 68, 68, 0.15)',
              border: '1px solid rgba(239, 68, 68, 0.4)',
              color: 'var(--danger-color)',
              padding: '0.75rem 1rem',
              borderRadius: '8px',
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem',
              marginBottom: '1.5rem',
              fontWeight: 600
            }}>
              <AlertCircle size={18} /> {saveError}
            </div>
          )}

          {/* Master PIN Section */}
          <h3 style={{ marginBottom: '1.25rem', display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#f59e0b' }}>
            <KeyRound size={20} /> Master Access PIN (Keypad &amp; Dashboard)
          </h3>

          <div className="input-group" style={{ marginBottom: '1.75rem' }}>
            <label style={{ fontWeight: 600 }}>Master PIN (4â€“6 digits, 0-9 / A-D)</label>
            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
              <input
                type={showMasterPin ? 'text' : 'password'}
                maxLength={6}
                value={settings.masterPin}
                onChange={(e) => setSettings({ ...settings, masterPin: e.target.value.toUpperCase().replace(/[^0-9A-D]/g, '') })}
                placeholder="000000"
                style={{ flex: 1, letterSpacing: '0.2em', fontWeight: 600 }}
              />
              <button
                type="button"
                className="btn"
                onClick={() => setShowMasterPin(!showMasterPin)}
                style={{ padding: '0.65rem 0.9rem', background: '#f8fafc', border: '1px solid var(--border-color)' }}
                title={showMasterPin ? 'Hide PIN' : 'Show PIN'}
              >
                {showMasterPin ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
            <small style={{ color: 'var(--text-secondary)' }}>
              Works on both the physical 4Ã—4 Arduino keypad (press # to submit) and the Dashboard Backup Keypad.
            </small>
          </div>

          {/* Dynamic Auto-Lock Timer Section */}
          <h3 style={{ marginBottom: '1.25rem', display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--primary-color)' }}>
            <Clock size={20} /> Automatic Door-Lock Timer (Relay & System)
          </h3>

          <div className="input-group">
            <label style={{ fontWeight: 600 }}>Auto-Lock Duration</label>
            <select
              value={presetDuration}
              onChange={(e) => handlePresetChange(e.target.value)}
              style={{
                width: '100%',
                background: '#f8fafc',
                border: '1px solid var(--border-color)',
                color: 'var(--text-primary)',
                padding: '0.75rem',
                borderRadius: '8px',
                outline: 'none',
                fontSize: '0.95rem'
              }}
            >
              <optgroup label="Seconds">
                <option value="3">3 Seconds (Fast)</option>
                <option value="5">5 Seconds (Default / Recommended)</option>
                <option value="10">10 Seconds</option>
                <option value="15">15 Seconds</option>
                <option value="30">30 Seconds</option>
              </optgroup>
              <optgroup label="Minutes">
                <option value="60">1 Minute (60 seconds)</option>
                <option value="120">2 Minutes (120 seconds)</option>
                <option value="300">5 Minutes (300 seconds)</option>
              </optgroup>
              <option value="custom">âš™ï¸ Custom Duration (Enter Seconds / Minutes)...</option>
            </select>
          </div>

          {/* Custom Duration Fields (if custom selected) */}
          {presetDuration === 'custom' && (
            <div style={{
              display: 'grid',
              gridTemplateColumns: '2fr 1fr',
              gap: '0.75rem',
              marginTop: '0.75rem',
              padding: '0.75rem',
              background: '#fafbfc',
              borderRadius: '8px',
              border: '1px solid rgba(232, 115, 14, 0.12)'
            }}>
              <div className="input-group" style={{ margin: 0 }}>
                <label style={{ fontSize: '0.8rem' }}>Enter Value</label>
                <input
                  type="number"
                  min="1"
                  max="3600"
                  value={customValue}
                  onChange={(e) => handleCustomValueChange(e.target.value)}
                  style={{ width: '100%', padding: '0.6rem' }}
                />
              </div>
              <div className="input-group" style={{ margin: 0 }}>
                <label style={{ fontSize: '0.8rem' }}>Time Unit</label>
                <select
                  value={customUnit}
                  onChange={(e) => handleCustomUnitChange(e.target.value)}
                  style={{
                    width: '100%',
                    background: '#f8fafc',
                    border: '1px solid var(--border-color)',
                    color: 'var(--text-primary)',
                    padding: '0.6rem',
                    borderRadius: '8px'
                  }}
                >
                  <option value="seconds">Seconds</option>
                  <option value="minutes">Minutes</option>
                </select>
              </div>
            </div>
          )}

          <div style={{ marginTop: '0.5rem', marginBottom: '1.5rem', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
            Selected auto-lock duration: <strong style={{ color: 'var(--primary-color)' }}>{settings.autoLockDuration} seconds</strong>
            {settings.autoLockDuration >= 60 && ` (~${(settings.autoLockDuration / 60).toFixed(1)} min)`}.
            Upon unlock, Arduino relay remains energized for this exact duration, then automatically deactivates and logs the relocking event.
          </div>

          {/* Recognition Settings */}
          <h3 style={{ margin: '2rem 0 1.25rem 0', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Sliders size={20} /> Recognition Settings
          </h3>
          <div className="input-group">
            <label>Confidence Threshold (0.1 - 1.0)</label>
            <input 
              type="number" 
              step="0.05" 
              min="0.1" 
              max="1.0" 
              value={settings.confidenceThreshold} 
              onChange={(e) => setSettings({...settings, confidenceThreshold: e.target.value})} 
            />
            <small style={{ color: 'var(--text-secondary)' }}>Matches above 80% (0.80) are authorized; matches below are classified as Unknown.</small>
          </div>

          {/* Hardware Settings */}
          <h3 style={{ margin: '2rem 0 1.25rem 0', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Camera size={20} /> Hardware Settings
          </h3>
          <div className="input-group">
            <label>Active Camera Index</label>
            <input 
              type="number" 
              min="0" 
              value={settings.cameraIndex} 
              onChange={(e) => setSettings({...settings, cameraIndex: e.target.value})} 
            />
            <small style={{ color: 'var(--text-secondary)' }}>Index 0 is usually the default webcam.</small>
          </div>

          <div className="input-group" style={{ marginTop: '1rem' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Cpu size={16} /> Arduino USB COM Port
            </label>
            <select
              value={settings.arduinoPort}
              onChange={(e) => setSettings({...settings, arduinoPort: e.target.value})}
              style={{ width: '100%', background: '#f8fafc', border: '1px solid var(--border-color)', color: 'var(--text-primary)', padding: '0.75rem', borderRadius: '8px', outline: 'none' }}
            >
              <option value="AUTO">Auto-Detect Arduino (Recommended)</option>
              {availablePorts.map((p) => (
                <option key={p.device} value={p.device}>
                  {p.device} - {p.description}
                </option>
              ))}
            </select>
            <small style={{ color: 'var(--text-secondary)' }}>
              Auto-detect searches for Arduino Uno/CH340/FTDI devices. You can also explicitly select a COM port.
            </small>
          </div>

          {/* Storage & Display */}
          <h3 style={{ margin: '2rem 0 1.25rem 0', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Database size={20} /> Storage & Display
          </h3>
          <div className="input-group">
            <label>Theme</label>
            <select 
              value={settings.theme} 
              onChange={(e) => setSettings({...settings, theme: e.target.value})}
              style={{ width: '100%', background: '#f8fafc', border: '1px solid var(--border-color)', color: 'var(--text-primary)', padding: '0.75rem', borderRadius: '8px', outline: 'none' }}
            >
              <option value="Light">Light Theme (Active)</option>
              <option value="Dark">Dark Theme</option>
            </select>
          </div>

          <div style={{ marginTop: '2rem', display: 'flex', justifyContent: 'flex-end' }}>
            <button type="submit" className="btn btn-primary" disabled={isSaving} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 600, padding: '0.75rem 2rem' }}>
              <Save size={18} /> {isSaving ? 'Saving...' : 'Save Settings'}
            </button>
          </div>
        </form>
      </div>

      {/* Temporary / Guest PINs Panel */}
      <div className="glass-panel" style={{ maxWidth: '650px', marginTop: '2rem' }}>
        <h3 style={{ marginBottom: '0.5rem', display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#34d399' }}>
          <KeyRound size={20} /> Temporary / Guest PINs
        </h3>
        <p style={{ color: 'var(--text-secondary)', fontSize: '0.88rem', marginBottom: '1.25rem' }}>
          Create time-limited or one-time PINs for guests, deliveries, or maintenance. Works on both the physical keypad and Dashboard.
        </p>

        {tempPinError && (
          <div style={{
            background: 'rgba(239, 68, 68, 0.15)',
            border: '1px solid rgba(239, 68, 68, 0.4)',
            color: 'var(--danger-color)',
            padding: '0.65rem 1rem',
            borderRadius: '8px',
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            marginBottom: '1rem',
            fontSize: '0.85rem'
          }}>
            <AlertCircle size={16} /> {tempPinError}
          </div>
        )}

        <form onSubmit={handleCreateTempPin} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.85rem', marginBottom: '1.5rem' }}>
          <div className="input-group" style={{ margin: 0 }}>
            <label style={{ fontSize: '0.82rem' }}>Guest / Label</label>
            <input
              type="text"
              placeholder="e.g. Delivery, Guest"
              value={newTempPin.label}
              onChange={(e) => setNewTempPin({ ...newTempPin, label: e.target.value })}
            />
          </div>

          <div className="input-group" style={{ margin: 0 }}>
            <label style={{ fontSize: '0.82rem' }}>PIN (4â€“6 digits, blank = auto)</label>
            <div style={{ display: 'flex', gap: '0.4rem' }}>
              <input
                type="text"
                maxLength={6}
                placeholder="Auto 6-digit"
                value={newTempPin.pin}
                onChange={(e) => setNewTempPin({ ...newTempPin, pin: e.target.value.toUpperCase().replace(/[^0-9A-D]/g, '') })}
                style={{ flex: 1, letterSpacing: '0.12em' }}
              />
              <button
                type="button"
                className="btn"
                onClick={handleGenerateRandomPin}
                title="Generate Random PIN"
                style={{ padding: '0.55rem 0.7rem', background: '#f8fafc', border: '1px solid var(--border-color)' }}
              >
                <RefreshCw size={15} />
              </button>
            </div>
          </div>

          <div className="input-group" style={{ margin: 0 }}>
            <label style={{ fontSize: '0.82rem' }}>Validity</label>
            <select
              value={newTempPin.validMinutes}
              onChange={(e) => setNewTempPin({ ...newTempPin, validMinutes: e.target.value })}
              style={{ width: '100%', background: '#f8fafc', border: '1px solid var(--border-color)', color: 'var(--text-primary)', padding: '0.65rem', borderRadius: '8px' }}
            >
              <option value="15">15 Minutes</option>
              <option value="60">1 Hour</option>
              <option value="360">6 Hours</option>
              <option value="1440">24 Hours</option>
              <option value="never">No Expiry</option>
            </select>
          </div>

          <div className="input-group" style={{ margin: 0 }}>
            <label style={{ fontSize: '0.82rem' }}>Max Uses</label>
            <select
              value={newTempPin.maxUses}
              onChange={(e) => setNewTempPin({ ...newTempPin, maxUses: e.target.value })}
              style={{ width: '100%', background: '#f8fafc', border: '1px solid var(--border-color)', color: 'var(--text-primary)', padding: '0.65rem', borderRadius: '8px' }}
            >
              <option value="1">1 Use (One-Time)</option>
              <option value="3">3 Uses</option>
              <option value="5">5 Uses</option>
              <option value="unlimited">Unlimited</option>
            </select>
          </div>

          <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'flex-end', marginTop: '0.25rem' }}>
            <button type="submit" className="btn btn-success" disabled={isCreatingTempPin} style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontWeight: 600 }}>
              <Plus size={16} /> {isCreatingTempPin ? 'Creating...' : 'Create Temporary PIN'}
            </button>
          </div>
        </form>

        {/* Active & Past Temporary PINs List */}
        {tempPins.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '1.25rem', color: 'var(--text-secondary)', fontSize: '0.88rem', background: '#fafbfc', borderRadius: '8px' }}>
            No temporary PINs created yet.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
            {tempPins.map((tp) => (
              <div
                key={tp.id}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '0.75rem 1rem',
                  background: '#fafbfc',
                  border: '1px solid var(--border-color)',
                  borderRadius: '8px',
                  gap: '0.75rem',
                  flexWrap: 'wrap'
                }}
              >
                <div>
                  <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                    <span>{tp.label}</span>
                    <code style={{ background: 'rgba(232, 115, 14, 0.1)', color: 'var(--primary-color)', padding: '0.15rem 0.5rem', borderRadius: '4px', letterSpacing: '0.12em' }}>
                      {tp.pin}
                    </code>
                    <span className={`badge ${tp.is_active ? 'success' : 'danger'}`} style={{ fontSize: '0.7rem' }}>
                      {tp.status}
                    </span>
                  </div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '0.25rem' }}>
                    Uses: {tp.uses_count}{tp.max_uses ? ` / ${tp.max_uses}` : ' / âˆž'}
                    {' Â· '}
                    Expires: {tp.expires_at ? new Date(tp.expires_at).toLocaleString() : 'Never'}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={() => handleDeleteTempPin(tp.id)}
                  style={{ padding: '0.4rem 0.65rem', fontSize: '0.8rem' }}
                  title="Revoke & Delete"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default Settings;
