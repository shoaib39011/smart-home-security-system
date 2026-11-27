import React, { useEffect, useState } from 'react';
import { Camera, Users, ShieldAlert, CheckCircle, Key, Lock, Unlock, X, AlertCircle, Power, Activity, Cpu, Wifi, WifiOff } from 'lucide-react';

const Dashboard = () => {
  const [stats, setStats] = useState({
    status: 'Standby (OFF)',
    system_enabled: false,
    camera_active: false,
    motion_detected: false,
    door_unlocked: false,
    arduino_connected: false,
    physical_lock_state: 'UNKNOWN',
    auto_lock_duration: 5,
    remaining_seconds: 0,
    registered_users_count: 0,
    today_recognized: 0,
    today_unknown: 0
  });

  const [showKeypad, setShowKeypad] = useState(false);
  const [pin, setPin] = useState('');
  const [unlockMessage, setUnlockMessage] = useState(null);
  const [keypadError, setKeypadError] = useState(null);
  const [isUnlocked, setIsUnlocked] = useState(false);
  const [isToggling, setIsToggling] = useState(false);
  const [streamKey, setStreamKey] = useState(Date.now());
  const [streamError, setStreamError] = useState(false);

  // Auto-retry stream every 4 seconds if it's errored and system is enabled
  useEffect(() => {
    if (streamError && stats.system_enabled) {
      const retryTimer = setTimeout(() => {
        setStreamError(false);
        setStreamKey(Date.now());
      }, 4000);
      return () => clearTimeout(retryTimer);
    }
  }, [streamError, stats.system_enabled]);

  // Reset stream when system is toggled on
  useEffect(() => {
    if (stats.system_enabled) {
      setStreamError(false);
      setStreamKey(Date.now());
    }
  }, [stats.system_enabled]);

  const fetchStatus = async () => {
    try {
      const res = await fetch('http://localhost:8000/api/users/status');
      if (res.ok) {
        const data = await res.json();
        setStats(data);
        if (!data.door_unlocked && data.physical_lock_state !== 'UNLOCKED') {
          setIsUnlocked(false);
          setUnlockMessage(null);
        }
      }
    } catch (err) {
      console.error("Failed to fetch system status", err);
    }
  };

  useEffect(() => {
    fetchStatus();
    const interval = setInterval(fetchStatus, 1000);
    return () => clearInterval(interval);
  }, []);

  const handleToggleSystem = async () => {
    setIsToggling(true);
    try {
      const res = await fetch('http://localhost:8000/api/video/toggle', { method: 'POST' });
      if (res.ok) {
        const data = await res.json();
        setStats(prev => ({
          ...prev,
          system_enabled: data.system_enabled,
          status: data.system_enabled ? 'Online' : 'Standby (OFF)'
        }));
        await fetchStatus();
      }
    } catch (err) {
      console.error("Failed to toggle system power", err);
    } finally {
      setIsToggling(false);
    }
  };

  const handleKeyPress = (num) => {
    if (pin.length < 6) {
      setPin(prev => prev + num);
      setKeypadError(null);
    }
  };

  const handleClearPin = () => {
    setPin('');
    setKeypadError(null);
  };

  const handleSubmitPin = async () => {
    if (pin.length === 0) return;
    try {
      const res = await fetch('http://localhost:8000/api/users/unlock-passcode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: pin })
      });
      const data = await res.json();
      if (res.ok) {
        setIsUnlocked(true);
        setUnlockMessage(data.message);
        setShowKeypad(false);
        setPin('');
        setStats(prev => ({ ...prev, door_unlocked: true }));
        
        const lockSec = stats.auto_lock_duration || 5;
        setTimeout(() => {
          setIsUnlocked(false);
          setUnlockMessage(null);
        }, lockSec * 1000);
      } else {
        setKeypadError(data.detail || "Invalid PIN");
        setPin('');
      }
    } catch (err) {
      setKeypadError("Connection error");
    }
  };

  const isDoorOpen = stats.door_unlocked || stats.physical_lock_state === 'UNLOCKED' || isUnlocked;

  return (
    <div>
      <div className="page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
        <div>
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
            Dashboard
          </span>
          <h1 style={{ margin: '0 0 0.3rem 0', fontSize: '1.6rem', fontWeight: 700, letterSpacing: '-0.02em' }}>
            Ai-Based Home Security System
          </h1>
          <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
            Real-time security monitoring & motion-activated surveillance.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
          <button 
            className={`btn ${stats.system_enabled ? 'btn-danger' : 'btn-success'}`}
            onClick={handleToggleSystem}
            disabled={isToggling}
          >
            <Power size={16} /> {stats.system_enabled ? 'Turn OFF' : 'Turn ON'}
          </button>

          <button className="btn" onClick={() => setShowKeypad(true)}>
            <Key size={16} /> Keypad Unlock
          </button>
        </div>
      </div>

      {!stats.system_enabled && (
        <div 
          className="glass-panel" 
          style={{ 
            padding: '2rem', 
            marginBottom: '1.5rem', 
            textAlign: 'center', 
            border: '1px solid var(--border-color)',
            background: '#fff'
          }}
        >
          <div style={{ display: 'inline-flex', padding: '1rem', borderRadius: '50%', background: 'var(--accent-light)', color: 'var(--primary-color)', marginBottom: '1rem' }}>
            <Power size={42} />
          </div>
          <h2 style={{ fontSize: '1.5rem', fontWeight: '700', marginBottom: '0.5rem', color: 'var(--text-primary)' }}>
            System Standby
          </h2>
          <p style={{ color: 'var(--text-secondary)', maxWidth: '500px', margin: '0 auto 1.5rem auto', fontSize: '0.95rem', lineHeight: '1.5' }}>
            The Smart Home Security system is currently powered down. Click below to activate live camera feed, motion detection, and AI face recognition.
          </p>
          <button
            className="btn btn-success"
            onClick={handleToggleSystem}
            disabled={isToggling}
            style={{ fontSize: '1rem', padding: '0.75rem 2rem' }}
          >
            <Power size={20} /> {isToggling ? 'Activating...' : 'Start System'}
          </button>
        </div>
      )}

      <div className="stats-grid">
        <div className="glass-panel stat-card">
          <div className="stat-title"><Camera size={14} style={{display:'inline', marginRight:'4px'}}/> System Power</div>
          <div className="stat-value" style={{fontSize: '1.3rem', color: stats.system_enabled ? 'var(--success-color)' : 'var(--danger-color)'}}>
            {stats.system_enabled ? 'ONLINE' : 'STANDBY'}
          </div>
        </div>

        <div className="glass-panel stat-card">
          <div className="stat-title"><Activity size={14} style={{display:'inline', marginRight:'4px'}}/> Motion Engine</div>
          <div className="stat-value" style={{fontSize: '1.15rem', color: stats.motion_detected ? 'var(--warning-color)' : 'var(--text-secondary)'}}>
            {stats.motion_detected ? '⚡ MOTION' : '💤 Idle'}
          </div>
        </div>

        <div className="glass-panel stat-card">
          <div className="stat-title"><Users size={14} style={{display:'inline', marginRight:'4px'}}/> Registered</div>
          <div className="stat-value">{stats.registered_users_count}</div>
        </div>

        <div className="glass-panel stat-card">
          <div className="stat-title"><CheckCircle size={14} style={{display:'inline', marginRight:'4px'}}/> Recognized Today</div>
          <div className="stat-value">{stats.today_recognized}</div>
        </div>

        <div className="glass-panel stat-card">
          <div className="stat-title"><Cpu size={14} style={{display:'inline', marginRight:'4px'}}/> Arduino / Relay</div>
          <div className="stat-value" style={{fontSize:'0.95rem', display:'flex', flexDirection:'column', gap:'3px'}}>
            <span style={{display:'flex', alignItems:'center', gap:'5px', color: stats.arduino_connected ? 'var(--success-color)' : 'var(--danger-color)'}}>
              {stats.arduino_connected ? <Wifi size={13}/> : <WifiOff size={13}/>}
              {stats.arduino_connected ? 'Connected' : 'Disconnected'}
            </span>
            <span style={{
              fontSize:'0.82rem',
              color: stats.physical_lock_state === 'UNLOCKED' ? 'var(--success-color)'
                   : stats.physical_lock_state === 'UNKNOWN' ? 'var(--text-secondary)'
                   : 'var(--danger-color)'
            }}>
              🔒 {stats.physical_lock_state}
            </span>
            <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
              Auto-Lock: {stats.auto_lock_duration || 5}s
            </span>
          </div>
        </div>
      </div>

      <div className="glass-panel" style={{ padding: '0', overflow: 'hidden' }}>
        <div style={{ padding: '0.85rem 1.25rem', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
          <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '1rem', fontWeight: 700 }}>
            Live Camera Feed
            {/* Lock state badge */}
            {stats.arduino_connected ? (
              stats.physical_lock_state === 'UNLOCKED' ? (
                <span className="badge success" style={{ display: 'flex', alignItems: 'center', gap: '4px', animation: 'pulse 2s infinite' }}>
                  <Unlock size={11} /> UNLOCKED {stats.remaining_seconds > 0 ? `(${stats.remaining_seconds}s)` : ''}
                </span>
              ) : stats.physical_lock_state === 'UNKNOWN' ? (
                <span className="badge" style={{ display: 'flex', alignItems: 'center', gap: '4px', background: 'rgba(100,116,139,0.1)', color: '#94a3b8' }}>
                  <Lock size={11} /> UNKNOWN
                </span>
              ) : (
                <span className="badge danger" style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <Lock size={11} /> LOCKED
                </span>
              )
            ) : (
              isDoorOpen ? (
                <span className="badge success" style={{ display: 'flex', alignItems: 'center', gap: '4px', animation: 'pulse 2s infinite' }}>
                  <Unlock size={11} /> UNLOCKED {stats.remaining_seconds > 0 ? `(${stats.remaining_seconds}s)` : ''}
                </span>
              ) : (
                <span className="badge danger" style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <Lock size={11} /> LOCKED
                </span>
              )
            )}
          </h3>
          
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
            {stats.motion_detected && stats.system_enabled && (
              <span className="badge warning">
                MOTION
              </span>
            )}
            <span className={`badge ${stats.camera_active ? 'success' : 'danger'}`}>
              {stats.camera_active ? 'LIVE' : 'OFF'}
            </span>
          </div>
        </div>
        <div style={{ width: '100%', height: '480px', backgroundColor: '#1e293b', display: 'flex', justifyContent: 'center', alignItems: 'center', position: 'relative', overflow: 'hidden' }}>
          <img 
            src={`http://localhost:8000/api/video/stream?t=${streamKey}`} 
            alt="Live Camera Feed"
            style={{ width: '100%', height: '100%', objectFit: 'contain', display: streamError ? 'none' : 'block' }}
            onLoad={() => setStreamError(false)}
            onError={() => {
              setStreamError(true);
            }}
          />
          {streamError && (
            <div style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: '2rem' }}>
              <Camera size={42} style={{ opacity: 0.3, marginBottom: '1rem', color: '#94a3b8' }} />
              <div style={{ fontSize: '1rem', fontWeight: 600, color: '#475569', marginBottom: '0.5rem' }}>Camera Stream Connecting...</div>
              <p style={{ fontSize: '0.88rem', maxWidth: '400px', margin: '0 auto 1.25rem auto', color: '#94a3b8' }}>
                Waiting for video feed. If the system was recently toggled, the stream will sync automatically.
              </p>
              <button 
                className="btn" 
                style={{ fontSize: '0.82rem', padding: '0.45rem 1.1rem' }}
                onClick={() => {
                  setStreamError(false);
                  setStreamKey(Date.now());
                }}
              >
                Reconnect
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Keypad Modal */}
      {showKeypad && (
        <div className="modal-overlay" onClick={() => setShowKeypad(false)}>
          <div className="keypad-card" onClick={(e) => e.stopPropagation()}>
            <div style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
              <h3 style={{ fontSize: '1.05rem', display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--text-primary)' }}>
                <Key size={18} color="var(--primary-color)" /> PIN Unlock
              </h3>
              <X size={20} style={{ cursor: 'pointer', color: 'var(--text-secondary)' }} onClick={() => setShowKeypad(false)} />
            </div>

            <div className="pin-display">
              {pin ? '•'.repeat(pin.length) : <span style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', letterSpacing: 'normal' }}>Enter 4–6 Digit PIN</span>}
            </div>

            {keypadError && (
              <div style={{ color: 'var(--danger-color)', fontSize: '0.82rem', marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                <AlertCircle size={14} /> {keypadError}
              </div>
            )}

            <div className="keypad-grid">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(num => (
                <button key={num} className="key-btn" onClick={() => handleKeyPress(num)}>{num}</button>
              ))}
              <button className="key-btn action" onClick={handleClearPin}>CLR</button>
              <button className="key-btn" onClick={() => handleKeyPress('0')}>0</button>
              <button className="key-btn" style={{ background: 'var(--success-color)', color: 'white', borderColor: 'var(--success-color)' }} onClick={handleSubmitPin}>
                <Unlock size={18} />
              </button>
            </div>

            <div style={{ marginTop: '1rem', fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
              Use your <strong>Master PIN</strong> or an active <strong>Temporary PIN</strong> (default: <strong>000000</strong>)
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Dashboard;
