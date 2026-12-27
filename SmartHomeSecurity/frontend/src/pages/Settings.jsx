import React, { useState, useEffect } from 'react';
import {
  Save, Camera, Sliders, Cpu, Clock, CheckCircle2,
  KeyRound, Plus, Trash2, Eye, EyeOff, RefreshCw, AlertCircle,
  ShieldCheck, Send, Bell, MessageSquare, Sun, Moon,
  ChevronRight, ChevronDown, Lock, Palette, Sparkles
} from 'lucide-react';
import { applyTheme } from '../utils/theme';

const ToggleSwitch = ({ checked, onChange, label, description }) => (
  <label
    style={{
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: '1rem',
      padding: '0.85rem 1rem',
      background: checked ? 'var(--accent-light)' : 'var(--surface-subtle)',
      border: `1px solid ${checked ? 'rgba(232, 115, 14, 0.35)' : 'var(--border-color)'}`,
      borderRadius: '10px',
      cursor: 'pointer',
      transition: 'all 0.2s ease'
    }}
  >
    <div>
      <div style={{ fontWeight: 600, fontSize: '0.9rem', color: 'var(--text-primary)' }}>{label}</div>
      {description && (
        <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: '0.2rem', lineHeight: '1.45' }}>
          {description}
        </div>
      )}
    </div>
    <div style={{ position: 'relative', width: '48px', height: '26px', flexShrink: 0 }}>
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        style={{ opacity: 0, width: 0, height: 0, position: 'absolute' }}
      />
      <span
        style={{
          position: 'absolute',
          inset: 0,
          borderRadius: '9999px',
          backgroundColor: checked ? 'var(--primary-color)' : 'var(--toggle-off)',
          transition: 'background-color 0.2s'
        }}
      />
      <span
        style={{
          position: 'absolute',
          top: '3px',
          left: checked ? '25px' : '3px',
          width: '20px',
          height: '20px',
          borderRadius: '50%',
          backgroundColor: '#ffffff',
          boxShadow: '0 1px 3px rgba(0,0,0,0.2)',
          transition: 'left 0.2s'
        }}
      />
    </div>
  </label>
);

const SettingsRow = ({
  id,
  isOpen,
  onToggle,
  icon: Icon,
  iconBg,
  iconColor,
  title,
  subtitle,
  badgeText,
  badgeTone = 'neutral',
  children
}) => {
  const badgeColors = {
    success: { bg: 'rgba(22, 163, 74, 0.12)', color: 'var(--success-color)' },
    warning: { bg: 'rgba(217, 119, 6, 0.12)', color: 'var(--warning-color)' },
    primary: { bg: 'var(--accent-light)', color: 'var(--primary-color)' },
    neutral: { bg: 'var(--surface-subtle)', color: 'var(--text-secondary)' }
  }[badgeTone];

  return (
    <div className="settings-row">
      <button
        type="button"
        id={`settings-row-${id}`}
        className={`settings-row-btn ${isOpen ? 'open' : ''}`}
        onClick={() => onToggle(id)}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.9rem', minWidth: 0 }}>
          <div
            className="settings-row-icon"
            style={{
              background: iconBg || 'var(--accent-light)',
              color: iconColor || 'var(--primary-color)'
            }}
          >
            <Icon size={18} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 600, fontSize: '0.95rem', color: 'var(--text-primary)' }}>
              {title}
            </div>
            <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: '0.15rem' }}>
              {subtitle}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexShrink: 0 }}>
          {badgeText && (
            <span
              className="badge"
              style={{
                background: badgeColors.bg,
                color: badgeColors.color,
                border: '1px solid var(--border-color)'
              }}
            >
              {badgeText}
            </span>
          )}
          {isOpen ? (
            <ChevronDown size={18} color="var(--text-secondary)" />
          ) : (
            <ChevronRight size={18} color="var(--text-secondary)" />
          )}
        </div>
      </button>

      {isOpen && <div className="settings-row-body">{children}</div>}
    </div>
  );
};

const Settings = () => {
  const [settings, setSettings] = useState({
    confidenceThreshold: 0.8,
    cameraIndex: 0,
    theme: 'Light',
    arduinoPort: 'AUTO',
    autoLockDuration: 5,
    masterPin: '000000',
    twoFactorEnabled: false,
    telegramEnabled: false,
    telegramBotToken: '',
    telegramChatId: '',
    telegramUsername: '',
    alertOnUnknown: true,
    alertOnUnlock: true,
    alertOnFailedPin: true
  });

  const [openSections, setOpenSections] = useState({});
  const [showMasterPin, setShowMasterPin] = useState(false);
  const [showBotToken, setShowBotToken] = useState(false);

  const [tempPins, setTempPins] = useState([]);
  const [newTempPin, setNewTempPin] = useState({
    label: '',
    pin: '',
    validMinutes: '60',
    maxUses: '1'
  });
  const [tempPinError, setTempPinError] = useState(null);
  const [isCreatingTempPin, setIsCreatingTempPin] = useState(false);

  const [presetDuration, setPresetDuration] = useState('5');
  const [customValue, setCustomValue] = useState(5);
  const [customUnit, setCustomUnit] = useState('seconds');

  const [availablePorts, setAvailablePorts] = useState([]);
  const [saveFeedback, setSaveFeedback] = useState({ type: '', message: '' });
  const [savedSection, setSavedSection] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const [telegramStatus, setTelegramStatus] = useState({ type: '', message: '' });
  const [isDetectingChat, setIsDetectingChat] = useState(false);
  const [isTestingAlert, setIsTestingAlert] = useState(false);

  const toggleSection = (id) => {
    setOpenSections(prev => ({ ...prev, [id]: !prev[id] }));
  };

  useEffect(() => {
    const fetchSettings = async () => {
      try {
        const res = await fetch('http://localhost:8000/api/settings/');
        if (res.ok) {
          const data = await res.json();
          const duration = data.auto_lock_duration || 5;
          const loadedTheme = applyTheme(data.theme || 'Light');
          setSettings(prev => ({
            ...prev,
            autoLockDuration: duration,
            confidenceThreshold: data.confidence_threshold ?? 0.8,
            cameraIndex: data.camera_index ?? 0,
            theme: loadedTheme,
            arduinoPort: data.arduino_port || 'AUTO',
            masterPin: data.master_pin || '000000',
            twoFactorEnabled: Boolean(data.two_factor_enabled),
            telegramEnabled: Boolean(data.telegram_enabled),
            telegramBotToken: data.telegram_bot_token || '',
            telegramChatId: data.telegram_chat_id || '',
            telegramUsername: data.telegram_username || '',
            alertOnUnknown: data.alert_on_unknown !== false,
            alertOnUnlock: data.alert_on_unlock !== false,
            alertOnFailedPin: data.alert_on_failed_pin !== false
          }));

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

  const persistAllSettings = async (override = {}) => {
    const merged = { ...settings, ...override };
    const payload = {
      auto_lock_duration: merged.autoLockDuration,
      confidence_threshold: parseFloat(merged.confidenceThreshold),
      camera_index: parseInt(merged.cameraIndex, 10),
      arduino_port: merged.arduinoPort,
      theme: merged.theme,
      master_pin: merged.masterPin,
      two_factor_enabled: Boolean(merged.twoFactorEnabled),
      telegram_enabled: Boolean(merged.telegramEnabled),
      telegram_bot_token: merged.telegramBotToken,
      telegram_chat_id: merged.telegramChatId,
      telegram_username: merged.telegramUsername,
      alert_on_unknown: Boolean(merged.alertOnUnknown),
      alert_on_unlock: Boolean(merged.alertOnUnlock),
      alert_on_failed_pin: Boolean(merged.alertOnFailedPin)
    };

    const res = await fetch('http://localhost:8000/api/settings/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    return { res, data };
  };

  const showToast = (type, message, ms = 3500) => {
    setSaveFeedback({ type, message });
    if (ms > 0) {
      setTimeout(() => setSaveFeedback({ type: '', message: '' }), ms);
    }
  };

  const handleSave = async (customSuccessMessage = 'Settings saved successfully!', sectionId = '') => {
    setIsSaving(true);
    setSaveFeedback({ type: '', message: '' });

    try {
      const { res, data } = await persistAllSettings();
      if (res.ok) {
        applyTheme(settings.theme);
        showToast('success', customSuccessMessage);
        if (sectionId) {
          setSavedSection(sectionId);
          setTimeout(() => setSavedSection(prev => (prev === sectionId ? '' : prev)), 2500);
        }
        if (sectionId === 'alerts') {
          setTelegramStatus({ type: 'success', message: customSuccessMessage });
        }
      } else {
        showToast('error', data.detail || 'Failed to save settings to backend.', 5000);
        if (sectionId === 'alerts') {
          setTelegramStatus({ type: 'error', message: data.detail || 'Failed to save Telegram settings.' });
        }
      }
    } catch (err) {
      console.error("Error saving settings", err);
      showToast('error', 'Error connecting to backend server.', 5000);
      if (sectionId === 'alerts') {
        setTelegramStatus({ type: 'error', message: 'Error connecting to backend server.' });
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleTwoFactor = async (nextVal) => {
    setSettings(prev => ({ ...prev, twoFactorEnabled: nextVal }));
    try {
      const { res } = await persistAllSettings({ twoFactorEnabled: nextVal });
      if (res.ok) {
        showToast('success', `Two-Factor Authentication ${nextVal ? 'enabled' : 'disabled'}.`);
      }
    } catch (err) {
      console.error("Failed to toggle 2FA", err);
    }
  };

  const handleThemeChange = async (nextTheme) => {
    const normalized = applyTheme(nextTheme);
    setSettings(prev => ({ ...prev, theme: normalized }));
    try {
      const { res } = await persistAllSettings({ theme: normalized });
      if (res.ok) {
        showToast('success', `Switched to ${normalized} theme.`);
      }
    } catch (err) {
      console.error("Failed to save theme", err);
    }
  };

  const handleDetectTelegramChat = async () => {
    setIsDetectingChat(true);
    setTelegramStatus({ type: '', message: '' });
    try {
      const res = await fetch('http://localhost:8000/api/settings/telegram/detect-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bot_token: settings.telegramBotToken,
          username: settings.telegramUsername
        })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        const nextChatId = data.chat_id;
        const nextUsername = data.username || settings.telegramUsername;
        setSettings(prev => ({
          ...prev,
          telegramChatId: nextChatId,
          telegramUsername: nextUsername,
          telegramEnabled: true
        }));
        await persistAllSettings({
          telegramChatId: nextChatId,
          telegramUsername: nextUsername,
          telegramEnabled: true
        });
        setTelegramStatus({ type: 'success', message: `${data.message} (saved!)` });
      } else {
        setTelegramStatus({ type: 'error', message: data.detail || 'Could not detect Chat ID.' });
      }
    } catch (err) {
      setTelegramStatus({ type: 'error', message: 'Error connecting to backend server.' });
    } finally {
      setIsDetectingChat(false);
    }
  };

  const handleSendTestAlert = async () => {
    setIsTestingAlert(true);
    setTelegramStatus({ type: '', message: '' });
    try {
      await persistAllSettings();
      const res = await fetch('http://localhost:8000/api/settings/telegram/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bot_token: settings.telegramBotToken,
          chat_id: settings.telegramChatId
        })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setTelegramStatus({ type: 'success', message: data.message || 'Test alert sent! Check your Telegram.' });
      } else {
        setTelegramStatus({ type: 'error', message: data.detail || 'Failed to send test alert.' });
      }
    } catch (err) {
      setTelegramStatus({ type: 'error', message: 'Error connecting to backend server.' });
    } finally {
      setIsTestingAlert(false);
    }
  };

  const activeTempPinsCount = tempPins.filter(tp => tp.is_active).length;

  return (
    <div>
      <div className="page-header" style={{ marginBottom: '1.5rem' }}>
        <span style={{
          fontSize: '0.68rem',
          fontWeight: 700,
          letterSpacing: '0.08em',
          textTransform: 'uppercase',
          color: '#fff',
          background: 'var(--primary-color)',
          padding: '0.2rem 0.6rem',
          borderRadius: '4px',
          display: 'inline-block',
          marginBottom: '0.4rem'
        }}>
          Configuration
        </span>
        <h1>Settings</h1>
        <p>Select any category row below to inspect steps and configure your security system.</p>
      </div>

      {saveFeedback.message && (
        <div style={{
          maxWidth: '860px',
          background: saveFeedback.type === 'error' ? 'rgba(220, 38, 38, 0.1)' : 'rgba(22, 163, 74, 0.1)',
          border: `1px solid ${saveFeedback.type === 'error' ? 'rgba(220, 38, 38, 0.35)' : 'rgba(22, 163, 74, 0.35)'}`,
          color: saveFeedback.type === 'error' ? 'var(--danger-color)' : 'var(--success-color)',
          padding: '0.75rem 1rem',
          borderRadius: '10px',
          display: 'flex',
          alignItems: 'center',
          gap: '0.5rem',
          marginBottom: '1.25rem',
          fontWeight: 600,
          fontSize: '0.9rem'
        }}>
          {saveFeedback.type === 'error' ? <AlertCircle size={18} /> : <CheckCircle2 size={18} />}
          <span>{saveFeedback.message}</span>
        </div>
      )}

      <div className="settings-stack">
        {/* CATEGORY 1: SECURITY */}
        <div>
          <div className="settings-category-label">Security</div>
          <div className="settings-group-card">
            <SettingsRow
              id="two-factor"
              isOpen={!!openSections['two-factor']}
              onToggle={toggleSection}
              icon={ShieldCheck}
              title="Two-Factor Authentication (2FA)"
              subtitle="Require both Face Recognition and Keypad PIN to unlock"
              badgeText={settings.twoFactorEnabled ? 'Enabled (Face + PIN)' : 'Disabled'}
              badgeTone={settings.twoFactorEnabled ? 'success' : 'neutral'}
            >
              <ToggleSwitch
                checked={settings.twoFactorEnabled}
                onChange={handleToggleTwoFactor}
                label="Require Face + PIN for Door Unlock"
                description="When enabled, recognizing an authorized face will prompt for your Master or Temporary PIN (or vice versa) within 20 seconds before releasing the solenoid lock."
              />

              <div style={{
                marginTop: '1rem',
                padding: '0.85rem 1rem',
                borderRadius: '10px',
                background: 'var(--surface-subtle)',
                border: '1px solid var(--border-color)',
                fontSize: '0.82rem',
                color: 'var(--text-secondary)',
                lineHeight: '1.55'
              }}>
                <strong style={{ color: 'var(--text-primary)' }}>How 2FA Unlock Works:</strong>
                <div>1. Stand in front of the camera (Arduino LCD shows <code>FACE OK: Name / Enter PIN</code>) and enter your PIN on the keypad or Dashboard.</div>
                <div>2. Or enter your PIN first (LCD shows <code>PIN VERIFIED / Scan Face Now...</code>) and look at the camera within 20s.</div>
              </div>
            </SettingsRow>

            <SettingsRow
              id="alerts"
              isOpen={!!openSections['alerts']}
              onToggle={toggleSection}
              icon={Bell}
              title="Mobile Alerts (Telegram)"
              subtitle="Instant phone notifications & camera snapshots via Telegram Bot"
              badgeText={
                settings.telegramEnabled
                  ? (settings.telegramChatId ? 'Active' : 'Setup Incomplete')
                  : 'Off'
              }
              badgeTone={
                settings.telegramEnabled
                  ? (settings.telegramChatId ? 'success' : 'warning')
                  : 'neutral'
              }
            >
              <div style={{
                background: 'var(--surface-subtle)',
                border: '1px solid var(--border-color)',
                borderRadius: '10px',
                padding: '0.85rem 1rem',
                fontSize: '0.82rem',
                color: 'var(--text-secondary)',
                marginBottom: '1.1rem',
                lineHeight: '1.55'
              }}>
                <strong style={{ color: 'var(--text-primary)' }}>Setup Steps:</strong>
                <div>1. Message <strong>@BotFather</strong> on Telegram → send <code>/newbot</code> → copy your Bot Token below.</div>
                <div>2. Open your newly created bot in Telegram and send <code>/start</code>.</div>
                <div>3. Enter your Telegram <strong>@username</strong> (optional) and click <strong>Auto-Detect Chat ID</strong>.</div>
              </div>

              {telegramStatus.message && (
                <div style={{
                  background: telegramStatus.type === 'error' ? 'rgba(220, 38, 38, 0.1)' : 'rgba(22, 163, 74, 0.1)',
                  border: `1px solid ${telegramStatus.type === 'error' ? 'rgba(220, 38, 38, 0.35)' : 'rgba(22, 163, 74, 0.35)'}`,
                  color: telegramStatus.type === 'error' ? 'var(--danger-color)' : 'var(--success-color)',
                  padding: '0.65rem 0.9rem',
                  borderRadius: '8px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.5rem',
                  marginBottom: '1rem',
                  fontSize: '0.84rem',
                  fontWeight: 600
                }}>
                  {telegramStatus.type === 'error' ? <AlertCircle size={16} /> : <CheckCircle2 size={16} />}
                  <span>{telegramStatus.message}</span>
                </div>
              )}

              <div style={{ marginBottom: '1.1rem' }}>
                <ToggleSwitch
                  checked={settings.telegramEnabled}
                  onChange={(val) => setSettings(prev => ({ ...prev, telegramEnabled: val }))}
                  label="Enable Telegram Mobile Alerts"
                  description="Deliver real-time alerts to your phone in the background."
                />
              </div>

              <div className="input-group">
                <label>Telegram Bot Token</label>
                <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                  <input
                    type={showBotToken ? 'text' : 'password'}
                    placeholder="123456789:ABCdefGHIjklMNOpqrsTUVwxyz"
                    value={settings.telegramBotToken}
                    onChange={(e) => setSettings({ ...settings, telegramBotToken: e.target.value })}
                    style={{ flex: 1 }}
                  />
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setShowBotToken(!showBotToken)}
                    style={{ padding: '0.65rem 0.9rem', border: '1px solid var(--border-color)' }}
                    title={showBotToken ? 'Hide Token' : 'Show Token'}
                  >
                    {showBotToken ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                <div className="input-group">
                  <label>Your Telegram @username</label>
                  <input
                    type="text"
                    placeholder="@yourusername"
                    value={settings.telegramUsername}
                    onChange={(e) => setSettings({ ...settings, telegramUsername: e.target.value })}
                  />
                </div>
                <div className="input-group">
                  <label>Chat ID (auto-filled)</label>
                  <input
                    type="text"
                    placeholder="e.g. 987654321"
                    value={settings.telegramChatId}
                    onChange={(e) => setSettings({ ...settings, telegramChatId: e.target.value })}
                  />
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginBottom: '1.15rem', padding: '0.85rem 1rem', background: 'var(--surface-subtle)', borderRadius: '10px', border: '1px solid var(--border-color)' }}>
                <div style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Alert Triggers
                </div>
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', fontSize: '0.88rem', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={settings.alertOnUnknown}
                    onChange={(e) => setSettings({ ...settings, alertOnUnknown: e.target.checked })}
                  />
                  Unknown Person / Intrusion (includes snapshot photo)
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', fontSize: '0.88rem', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={settings.alertOnUnlock}
                    onChange={(e) => setSettings({ ...settings, alertOnUnlock: e.target.checked })}
                  />
                  Door Unlocked (Face, PIN, or 2FA Face + PIN)
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', fontSize: '0.88rem', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={settings.alertOnFailedPin}
                    onChange={(e) => setSettings({ ...settings, alertOnFailedPin: e.target.checked })}
                  />
                  Failed PIN Attempt / Keypad Lockout
                </label>
              </div>

              <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={handleDetectTelegramChat}
                    disabled={isDetectingChat}
                  >
                    <MessageSquare size={15} /> {isDetectingChat ? 'Detecting...' : 'Auto-Detect Chat ID'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-success"
                    onClick={handleSendTestAlert}
                    disabled={isTestingAlert}
                  >
                    <Send size={15} /> {isTestingAlert ? 'Sending...' : 'Send Test Alert'}
                  </button>
                </div>
                <button
                  type="button"
                  className={`btn ${savedSection === 'alerts' ? 'btn-success' : ''}`}
                  onClick={() => handleSave('Telegram alert settings saved!', 'alerts')}
                  disabled={isSaving}
                >
                  {savedSection === 'alerts' ? (
                    <><CheckCircle2 size={15} /> Saved!</>
                  ) : (
                    <><Save size={15} /> {isSaving ? 'Saving...' : 'Save Alerts'}</>
                  )}
                </button>
              </div>
            </SettingsRow>
          </div>
        </div>

        {/* CATEGORY 2: PIN & LOCK */}
        <div>
          <div className="settings-category-label">Access &amp; Lock Control</div>
          <div className="settings-group-card">
            <SettingsRow
              id="pin-management"
              isOpen={!!openSections['pin-management']}
              onToggle={toggleSection}
              icon={KeyRound}
              iconColor="var(--warning-color)"
              iconBg="rgba(217, 119, 6, 0.12)"
              title="PIN Management"
              subtitle="Master Access PIN & time-limited or one-time Guest PINs"
              badgeText={`${activeTempPinsCount} Active Temp PIN${activeTempPinsCount === 1 ? '' : 's'}`}
              badgeTone={activeTempPinsCount > 0 ? 'primary' : 'neutral'}
            >
              {/* Master PIN */}
              <div style={{ marginBottom: '1.5rem', paddingBottom: '1.5rem', borderBottom: '1px solid var(--border-color)' }}>
                <h4 style={{ marginBottom: '0.75rem', fontSize: '0.92rem', color: 'var(--text-primary)' }}>
                  Master Access PIN
                </h4>
                <div className="input-group" style={{ marginBottom: '0.75rem' }}>
                  <label>Master PIN (4–6 digits, 0-9 / A-D)</label>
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
                      className="btn btn-secondary"
                      onClick={() => setShowMasterPin(!showMasterPin)}
                      style={{ padding: '0.65rem 0.9rem', border: '1px solid var(--border-color)' }}
                      title={showMasterPin ? 'Hide PIN' : 'Show PIN'}
                    >
                      {showMasterPin ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                    <button
                      type="button"
                      className={`btn ${savedSection === 'pin' ? 'btn-success' : ''}`}
                      onClick={() => handleSave('Master PIN updated!', 'pin')}
                      disabled={isSaving}
                    >
                      {savedSection === 'pin' ? (
                        <><CheckCircle2 size={15} /> Saved!</>
                      ) : (
                        <><Save size={15} /> Save PIN</>
                      )}
                    </button>
                  </div>
                  <small style={{ color: 'var(--text-secondary)' }}>
                    Works on both the physical 4×4 Arduino keypad (press # to submit) and the Dashboard Keypad.
                  </small>
                </div>
              </div>

              {/* Temporary / Guest PINs */}
              <div>
                <h4 style={{ marginBottom: '0.35rem', fontSize: '0.92rem', color: 'var(--text-primary)' }}>
                  Temporary / Guest PINs
                </h4>
                <p style={{ color: 'var(--text-secondary)', fontSize: '0.82rem', marginBottom: '1rem' }}>
                  Create expiring or one-time PINs for guests, deliveries, or maintenance.
                </p>

                {tempPinError && (
                  <div style={{
                    background: 'rgba(220, 38, 38, 0.1)',
                    border: '1px solid rgba(220, 38, 38, 0.35)',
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

                <form onSubmit={handleCreateTempPin} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.85rem', marginBottom: '1.15rem' }}>
                  <div className="input-group" style={{ margin: 0 }}>
                    <label>Guest / Label</label>
                    <input
                      type="text"
                      placeholder="e.g. Delivery, Guest"
                      value={newTempPin.label}
                      onChange={(e) => setNewTempPin({ ...newTempPin, label: e.target.value })}
                    />
                  </div>

                  <div className="input-group" style={{ margin: 0 }}>
                    <label>PIN (4–6 digits, blank = auto)</label>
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
                        className="btn btn-secondary"
                        onClick={handleGenerateRandomPin}
                        title="Generate Random PIN"
                        style={{ padding: '0.55rem 0.7rem', border: '1px solid var(--border-color)' }}
                      >
                        <RefreshCw size={15} />
                      </button>
                    </div>
                  </div>

                  <div className="input-group" style={{ margin: 0 }}>
                    <label>Validity</label>
                    <select
                      value={newTempPin.validMinutes}
                      onChange={(e) => setNewTempPin({ ...newTempPin, validMinutes: e.target.value })}
                    >
                      <option value="15">15 Minutes</option>
                      <option value="60">1 Hour</option>
                      <option value="360">6 Hours</option>
                      <option value="1440">24 Hours</option>
                      <option value="never">No Expiry</option>
                    </select>
                  </div>

                  <div className="input-group" style={{ margin: 0 }}>
                    <label>Max Uses</label>
                    <select
                      value={newTempPin.maxUses}
                      onChange={(e) => setNewTempPin({ ...newTempPin, maxUses: e.target.value })}
                    >
                      <option value="1">1 Use (One-Time)</option>
                      <option value="3">3 Uses</option>
                      <option value="5">5 Uses</option>
                      <option value="unlimited">Unlimited</option>
                    </select>
                  </div>

                  <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'flex-end' }}>
                    <button type="submit" className="btn btn-success" disabled={isCreatingTempPin}>
                      <Plus size={16} /> {isCreatingTempPin ? 'Creating...' : 'Create Temporary PIN'}
                    </button>
                  </div>
                </form>

                {tempPins.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '1rem', color: 'var(--text-secondary)', fontSize: '0.85rem', background: 'var(--surface-subtle)', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                    No temporary PINs created yet.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                    {tempPins.map((tp) => (
                      <div
                        key={tp.id}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          padding: '0.7rem 0.95rem',
                          background: 'var(--surface-subtle)',
                          border: '1px solid var(--border-color)',
                          borderRadius: '8px',
                          gap: '0.75rem',
                          flexWrap: 'wrap'
                        }}
                      >
                        <div>
                          <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
                            <span>{tp.label}</span>
                            <code style={{ background: 'rgba(232, 115, 14, 0.1)', color: 'var(--primary-color)', padding: '0.15rem 0.5rem', borderRadius: '4px', letterSpacing: '0.12em' }}>
                              {tp.pin}
                            </code>
                            <span className={`badge ${tp.is_active ? 'success' : 'danger'}`} style={{ fontSize: '0.7rem' }}>
                              {tp.status}
                            </span>
                          </div>
                          <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
                            Uses: {tp.uses_count}{tp.max_uses ? ` / ${tp.max_uses}` : ' / ∞'}
                            {' · '}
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
            </SettingsRow>

            <SettingsRow
              id="lock-settings"
              isOpen={!!openSections['lock-settings']}
              onToggle={toggleSection}
              icon={Lock}
              title="Lock & Arduino Settings"
              subtitle="Auto-relock timer duration and Arduino serial COM port"
              badgeText={`${settings.autoLockDuration}s · ${settings.arduinoPort}`}
              badgeTone="primary"
            >
              <div className="input-group">
                <label style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Clock size={15} /> Auto-Lock Duration
                </label>
                <select
                  value={presetDuration}
                  onChange={(e) => handlePresetChange(e.target.value)}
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
                  <option value="custom">Custom Duration (Enter Seconds / Minutes)...</option>
                </select>
              </div>

              {presetDuration === 'custom' && (
                <div style={{
                  display: 'grid',
                  gridTemplateColumns: '2fr 1fr',
                  gap: '0.75rem',
                  marginBottom: '1rem',
                  padding: '0.75rem',
                  background: 'var(--surface-subtle)',
                  borderRadius: '8px',
                  border: '1px solid rgba(232, 115, 14, 0.2)'
                }}>
                  <div className="input-group" style={{ margin: 0 }}>
                    <label>Enter Value</label>
                    <input
                      type="number"
                      min="1"
                      max="3600"
                      value={customValue}
                      onChange={(e) => handleCustomValueChange(e.target.value)}
                    />
                  </div>
                  <div className="input-group" style={{ margin: 0 }}>
                    <label>Time Unit</label>
                    <select
                      value={customUnit}
                      onChange={(e) => handleCustomUnitChange(e.target.value)}
                    >
                      <option value="seconds">Seconds</option>
                      <option value="minutes">Minutes</option>
                    </select>
                  </div>
                </div>
              )}

              <div style={{ marginBottom: '1.25rem', fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                Selected auto-lock duration: <strong style={{ color: 'var(--primary-color)' }}>{settings.autoLockDuration}s</strong>
                {settings.autoLockDuration >= 60 && ` (~${(settings.autoLockDuration / 60).toFixed(1)} min)`}.
                Relay unlocks for this duration, then automatically resets hardware and LCD display back to locked state.
              </div>

              <div className="input-group">
                <label style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Cpu size={15} /> Arduino USB COM Port
                </label>
                <select
                  value={settings.arduinoPort}
                  onChange={(e) => setSettings({ ...settings, arduinoPort: e.target.value })}
                >
                  <option value="AUTO">Auto-Detect Arduino (Recommended)</option>
                  {availablePorts.map((p) => (
                    <option key={p.device} value={p.device}>
                      {p.device} - {p.description}
                    </option>
                  ))}
                </select>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  className={`btn ${savedSection === 'lock' ? 'btn-success' : ''}`}
                  onClick={() => handleSave('Lock & Arduino settings saved!', 'lock')}
                  disabled={isSaving}
                >
                  {savedSection === 'lock' ? (
                    <><CheckCircle2 size={15} /> Saved!</>
                  ) : (
                    <><Save size={15} /> {isSaving ? 'Saving...' : 'Save Lock Settings'}</>
                  )}
                </button>
              </div>
            </SettingsRow>
          </div>
        </div>

        {/* CATEGORY 3: CAMERA & AI */}
        <div>
          <div className="settings-category-label">Camera &amp; AI Recognition</div>
          <div className="settings-group-card">
            <SettingsRow
              id="camera-settings"
              isOpen={!!openSections['camera-settings']}
              onToggle={toggleSection}
              icon={Camera}
              title="Camera & Recognition Settings"
              subtitle="Webcam device index and face-match confidence threshold"
              badgeText={`Cam #${settings.cameraIndex} · ${Math.round(Number(settings.confidenceThreshold) * 100)}%`}
              badgeTone="neutral"
            >
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                <div className="input-group">
                  <label style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <Sliders size={15} /> Confidence Threshold (0.1 – 1.0)
                  </label>
                  <input
                    type="number"
                    step="0.05"
                    min="0.1"
                    max="1.0"
                    value={settings.confidenceThreshold}
                    onChange={(e) => setSettings({ ...settings, confidenceThreshold: e.target.value })}
                  />
                  <small style={{ color: 'var(--text-secondary)' }}>
                    Scores above threshold unlock/verify; lower scores trigger Unknown alerts.
                  </small>
                </div>

                <div className="input-group">
                  <label style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <Camera size={15} /> Active Camera Index
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={settings.cameraIndex}
                    onChange={(e) => setSettings({ ...settings, cameraIndex: e.target.value })}
                  />
                  <small style={{ color: 'var(--text-secondary)' }}>
                    Index 0 is usually the default built-in or primary USB webcam.
                  </small>
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  className={`btn ${savedSection === 'camera' ? 'btn-success' : ''}`}
                  onClick={() => handleSave('Camera & recognition settings saved!', 'camera')}
                  disabled={isSaving}
                >
                  {savedSection === 'camera' ? (
                    <><CheckCircle2 size={15} /> Saved!</>
                  ) : (
                    <><Save size={15} /> {isSaving ? 'Saving...' : 'Save Camera Settings'}</>
                  )}
                </button>
              </div>
            </SettingsRow>
          </div>
        </div>

        {/* CATEGORY 4: APPEARANCE */}
        <div>
          <div className="settings-category-label">Appearance</div>
          <div className="settings-group-card">
            <SettingsRow
              id="appearance"
              isOpen={!!openSections['appearance']}
              onToggle={toggleSection}
              icon={Palette}
              title="Display Theme"
              subtitle="Switch dashboard palette between Light, Dark, or Liquid Glass"
              badgeText={settings.theme}
              badgeTone="primary"
            >
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.85rem' }}>
                <button
                  type="button"
                  onClick={() => handleThemeChange('Light')}
                  className={`btn ${settings.theme === 'Light' ? '' : 'btn-secondary'}`}
                  style={{
                    justifyContent: 'center',
                    padding: '0.9rem 0.75rem',
                    border: `1px solid ${settings.theme === 'Light' ? 'var(--primary-color)' : 'var(--border-color)'}`
                  }}
                >
                  <Sun size={17} /> Light
                </button>
                <button
                  type="button"
                  onClick={() => handleThemeChange('Dark')}
                  className={`btn ${settings.theme === 'Dark' ? '' : 'btn-secondary'}`}
                  style={{
                    justifyContent: 'center',
                    padding: '0.9rem 0.75rem',
                    border: `1px solid ${settings.theme === 'Dark' ? 'var(--primary-color)' : 'var(--border-color)'}`
                  }}
                >
                  <Moon size={17} /> Dark
                </button>
                <button
                  type="button"
                  onClick={() => handleThemeChange('Liquid Glass')}
                  className={`btn ${settings.theme === 'Liquid Glass' ? '' : 'btn-secondary'}`}
                  style={{
                    justifyContent: 'center',
                    padding: '0.9rem 0.75rem',
                    border: `1px solid ${settings.theme === 'Liquid Glass' ? 'var(--primary-color)' : 'var(--border-color)'}`
                  }}
                >
                  <Sparkles size={17} /> Liquid Glass
                </button>
              </div>
            </SettingsRow>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Settings;
