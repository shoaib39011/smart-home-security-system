import React, { useEffect, useState } from 'react';
import { Search, X, Camera, Clock, User, ShieldAlert, CheckCircle, Tag, Eye } from 'lucide-react';

const VisitorLog = () => {
  const [logs, setLogs] = useState([]);
  const [search, setSearch] = useState('');
  const [selectedLog, setSelectedLog] = useState(null);

  useEffect(() => {
    const fetchLogs = async () => {
      try {
        const res = await fetch('http://localhost:8000/api/logs/');
        if (res.ok) {
          const data = await res.json();
          setLogs(data);
        }
      } catch (err) {
        console.error("Failed to fetch logs", err);
      }
    };
    
    fetchLogs();
    const interval = setInterval(fetchLogs, 4000);
    return () => clearInterval(interval);
  }, []);

  const formatTimestamp = (ts) => {
    if (!ts) return 'N/A';
    const dateObj = new Date(ts);
    if (isNaN(dateObj.getTime())) return ts;
    return dateObj.toLocaleString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true
    });
  };

  const calculateDuration = (entryTs, exitTs) => {
    if (!entryTs) return 'N/A';
    const start = new Date(entryTs).getTime();
    const end = exitTs ? new Date(exitTs).getTime() : Date.now();
    if (isNaN(start) || isNaN(end)) return 'N/A';
    
    const diffSec = Math.max(0, Math.floor((end - start) / 1000));
    if (diffSec < 60) return `${diffSec}s`;
    const mins = Math.floor(diffSec / 60);
    const secs = diffSec % 60;
    return `${mins}m ${secs}s`;
  };

  const filteredLogs = logs.filter(log => 
    log.recognized_name.toLowerCase().includes(search.toLowerCase()) || 
    log.status.toLowerCase().includes(search.toLowerCase()) ||
    (log.clothing_color && log.clothing_color.toLowerCase().includes(search.toLowerCase()))
  );

  return (
    <div>
      <div className="page-header">
        <h1>Visitor Logs</h1>
        <p>Complete history of authorized entries, unknown intrusions, clothing features & entry/exit timestamps.</p>
      </div>

      <div className="glass-panel" style={{ padding: '0', overflow: 'hidden' }}>
        <div style={{ padding: '1.5rem', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
          <h3 style={{ margin: 0 }}>Event History & Entry/Exit Tracking</h3>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', background: 'var(--surface-subtle)', padding: '0.5rem 1rem', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
            <Search size={16} color="var(--text-secondary)" />
            <input 
              type="text" 
              placeholder="Search name, status, clothing..." 
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{ background: 'transparent', border: 'none', color: 'var(--text-primary)', outline: 'none', width: '220px' }}
            />
          </div>
        </div>

        <div style={{ overflowX: 'auto' }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Entry Time</th>
                <th>Exit (Out) Time</th>
                <th>Person Name</th>
                <th>Status</th>
                <th>Clothing & Features</th>
                <th>Confidence</th>
                <th>Snapshot</th>
              </tr>
            </thead>
            <tbody>
              {filteredLogs.length > 0 ? filteredLogs.map((log) => (
                <tr key={log.visitor_id} style={{ cursor: 'pointer' }} onClick={() => setSelectedLog(log)}>
                  <td style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
                    {formatTimestamp(log.entry_time || log.timestamp)}
                  </td>
                  <td style={{ fontSize: '0.85rem' }}>
                    {log.exit_time ? (
                      <span style={{ color: 'var(--text-secondary)' }}>{formatTimestamp(log.exit_time)}</span>
                    ) : (
                      <span className="badge warning" style={{ fontSize: '0.75rem', padding: '0.2rem 0.5rem' }}>Active / On-Site</span>
                    )}
                  </td>
                  <td style={{ fontWeight: '600' }}>{log.recognized_name}</td>
                  <td>
                    <span className={`badge ${log.status.includes('Recognized') || log.status.includes('Unlocked') ? 'success' : 'danger'}`}>
                      {log.status}
                    </span>
                  </td>
                  <td style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                    {log.clothing_color || 'Standard Attire'}
                  </td>
                  <td>{(log.confidence * 100).toFixed(1)}%</td>
                  <td>
                    {log.image_path ? (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <img 
                          src={`http://localhost:8000${log.image_path}`} 
                          alt="Full scene" 
                          title="Full Camera Scene"
                          style={{ width: '42px', height: '42px', objectFit: 'cover', borderRadius: '6px', border: '1px solid var(--primary-color)' }} 
                        />
                        {log.face_image_path && log.face_image_path !== log.image_path && (
                          <img 
                            src={`http://localhost:8000${log.face_image_path}`} 
                            alt="Face crop" 
                            title="Detected Face Crop"
                            style={{ width: '42px', height: '42px', objectFit: 'cover', borderRadius: '6px', border: '1px solid var(--success-color)' }} 
                          />
                        )}
                        <Eye size={16} color="var(--primary-color)" />
                      </div>
                    ) : (
                      <span style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>No Snapshot</span>
                    )}
                  </td>
                </tr>
              )) : (
                <tr>
                  <td colSpan="7" style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-secondary)' }}>
                    No visitor logs recorded yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* In-Window Log Detail & Snapshot Modal */}
      {selectedLog && (
        <div className="modal-overlay" onClick={() => setSelectedLog(null)}>
          <div 
            className="glass-panel" 
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '90%',
              maxWidth: '750px',
              padding: '1.5rem',
              borderRadius: '16px',
              border: '1px solid var(--border-color)',
              background: 'var(--surface-color)',
              backdropFilter: 'blur(12px)',
              boxShadow: '0 20px 50px rgba(0,0,0,0.25)',
              maxHeight: '90vh',
              overflowY: 'auto'
            }}
          >
            {/* Modal Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-color)', pb: '1rem', marginBottom: '1.25rem' }}>
              <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '1.2rem' }}>
                <Camera color="var(--primary-color)" size={22} />
                Log Record Details #{selectedLog.visitor_id}
              </h3>
              <button 
                onClick={() => setSelectedLog(null)}
                style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', padding: '4px' }}
              >
                <X size={24} />
              </button>
            </div>

            {/* Modal Body */}
            <div style={{ display: 'grid', gridTemplateColumns: selectedLog.image_path ? '1fr 1fr' : '1fr', gap: '1.5rem' }}>
              {selectedLog.image_path && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                  <div>
                    <div style={{ fontSize: '0.85rem', color: 'var(--primary-color)', marginBottom: '0.4rem', fontWeight: '600', display: 'flex', alignItems: 'center', gap: '4px' }}>
                      <Camera size={15} /> 1. Full Camera Scene Window Snapshot
                    </div>
                    <img 
                      src={`http://localhost:8000${selectedLog.image_path}`} 
                      alt="Full Scene Snapshot"
                      style={{
                        width: '100%',
                        maxHeight: '220px',
                        objectFit: 'cover',
                        borderRadius: '10px',
                        border: '1px solid var(--border-color)',
                        backgroundColor: '#000'
                      }}
                    />
                  </div>

                  {selectedLog.face_image_path && (
                    <div>
                      <div style={{ fontSize: '0.85rem', color: 'var(--success-color)', marginBottom: '0.4rem', fontWeight: '600', display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <User size={15} /> 2. Extracted Person / Face Crop
                      </div>
                      <div style={{ display: 'flex', gap: '1rem', alignItems: 'center', background: 'var(--surface-subtle)', padding: '0.75rem', borderRadius: '10px', border: '1px solid var(--border-color)' }}>
                        <img 
                          src={`http://localhost:8000${selectedLog.face_image_path}`} 
                          alt="Face Crop"
                          style={{
                            width: '90px',
                            height: '90px',
                            objectFit: 'cover',
                            borderRadius: '8px',
                            border: '2px solid var(--success-color)'
                          }}
                        />
                        <div>
                          <div style={{ fontWeight: 'bold', fontSize: '1rem', color: 'var(--text-primary)' }}>{selectedLog.recognized_name}</div>
                          <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>AI Match: {(selectedLog.confidence * 100).toFixed(1)}%</div>
                          <div style={{ fontSize: '0.75rem', color: 'var(--primary-color)', marginTop: '3px' }}>{selectedLog.clothing_color || 'Standard Attire'}</div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                <div style={{ background: 'var(--surface-subtle)', padding: '1rem', borderRadius: '10px', border: '1px solid var(--border-color)' }}>
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Person Identification</div>
                  <div style={{ fontSize: '1.3rem', fontWeight: 'bold', marginTop: '2px', color: 'var(--text-primary)' }}>
                    {selectedLog.recognized_name}
                  </div>
                  <div style={{ marginTop: '0.5rem' }}>
                    <span className={`badge ${selectedLog.status.includes('Recognized') || selectedLog.status.includes('Unlocked') ? 'success' : 'danger'}`}>
                      {selectedLog.status}
                    </span>
                    <span className="badge" style={{ marginLeft: '0.5rem', background: 'rgba(100,116,139,0.1)' }}>
                      Match Score: {(selectedLog.confidence * 100).toFixed(1)}%
                    </span>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                  <div style={{ background: 'var(--surface-subtle)', padding: '0.75rem', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '4px' }}>
                      <Clock size={12} /> Entry Time
                    </div>
                    <div style={{ fontSize: '0.85rem', fontWeight: '600', marginTop: '4px' }}>
                      {formatTimestamp(selectedLog.entry_time || selectedLog.timestamp)}
                    </div>
                  </div>

                  <div style={{ background: 'var(--surface-subtle)', padding: '0.75rem', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '4px' }}>
                      <Clock size={12} /> Exit (Out) Time
                    </div>
                    <div style={{ fontSize: '0.85rem', fontWeight: '600', marginTop: '4px' }}>
                      {selectedLog.exit_time ? formatTimestamp(selectedLog.exit_time) : 'Active On-Site'}
                    </div>
                  </div>
                </div>

                <div style={{ background: 'var(--surface-subtle)', padding: '0.75rem', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '4px' }}>
                    <Tag size={12} /> Clothing Color & Physical Features
                  </div>
                  <div style={{ fontSize: '0.9rem', fontWeight: '600', marginTop: '4px', color: 'var(--primary-color)' }}>
                    {selectedLog.clothing_color || 'Standard Attire'}
                  </div>
                  {selectedLog.features && (
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
                      {selectedLog.features}
                    </div>
                  )}
                </div>

                <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                  Total Duration: <strong>{calculateDuration(selectedLog.entry_time || selectedLog.timestamp, selectedLog.exit_time)}</strong>
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div style={{ marginTop: '1.5rem', paddingTop: '1rem', borderTop: '1px solid var(--border-color)', display: 'flex', justifyContent: 'flex-end' }}>
              <button 
                className="btn btn-secondary" 
                onClick={() => setSelectedLog(null)}
                style={{ padding: '0.5rem 1.5rem' }}
              >
                Close Window
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default VisitorLog;
