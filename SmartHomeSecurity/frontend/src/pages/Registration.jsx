import React, { useState, useRef, useEffect } from 'react';
import { Camera, Upload, AlertCircle, Check, Trash2, ImagePlus, RefreshCw } from 'lucide-react';

const Registration = () => {
  const [capturedImages, setCapturedImages] = useState([]);
  const [formData, setFormData] = useState({ user_id: '', name: '', email: '' });
  const [status, setStatus] = useState({ type: '', message: '' });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isCapturing, setIsCapturing] = useState(false);
  const [streamKey, setStreamKey] = useState(Date.now());
  const [streamError, setStreamError] = useState(false);
  const fileInputRef = useRef(null);

  useEffect(() => {
    return () => {
      capturedImages.forEach(item => {
        if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      });
    };
  }, []);

  const captureImage = async () => {
    if (capturedImages.length >= 3) return;

    setIsCapturing(true);
    setStatus({ type: '', message: '' });

    try {
      const res = await fetch('http://localhost:8000/api/video/snapshot?mode=register');
      if (!res.ok) {
        let detail = 'Camera snapshot failed. Check webcam connection or upload a photo instead.';
        try {
          const errData = await res.json();
          if (errData && errData.detail) detail = errData.detail;
        } catch (_) {}
        throw new Error(detail);
      }

      const blob = await res.blob();
      const previewUrl = URL.createObjectURL(blob);

      setCapturedImages(prev => [...prev, { blob, previewUrl }]);
    } catch (err) {
      setStatus({ type: 'error', message: err.message || 'Could not capture photo from camera.' });
    } finally {
      setIsCapturing(false);
    }
  };

  const handleFileUpload = (e) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    const remainingSlots = 3 - capturedImages.length;
    const toAdd = files.slice(0, remainingSlots).map(file => ({
      blob: file,
      previewUrl: URL.createObjectURL(file)
    }));

    setCapturedImages(prev => [...prev, ...toAdd]);
    setStatus({ type: '', message: '' });
    e.target.value = '';
  };

  const removeImage = (index) => {
    const target = capturedImages[index];
    if (target && target.previewUrl) {
      URL.revokeObjectURL(target.previewUrl);
    }
    setCapturedImages(capturedImages.filter((_, i) => i !== index));
  };

  const handleInputChange = (e) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (capturedImages.length === 0) {
      setStatus({ type: 'error', message: 'Please capture or upload at least one image before registering.' });
      return;
    }

    setIsSubmitting(true);
    setStatus({ type: '', message: '' });

    const data = new FormData();
    data.append('user_id', formData.user_id);
    data.append('name', formData.name);
    data.append('email', formData.email || '');

    capturedImages.forEach((item, index) => {
      data.append('images', item.blob, `capture_${index}.jpg`);
    });

    try {
      const res = await fetch('http://localhost:8000/api/users/register', {
        method: 'POST',
        body: data,
      });

      const result = await res.json();

      if (res.ok) {
        setStatus({ type: 'success', message: result.message || `User "${formData.name}" registered successfully!` });
        setFormData({ user_id: '', name: '', email: '' });

        capturedImages.forEach(item => URL.revokeObjectURL(item.previewUrl));
        setCapturedImages([]);
      } else {
        setStatus({ type: 'error', message: result.detail || 'Registration failed.' });
      }
    } catch (err) {
      setStatus({ type: 'error', message: 'Failed to connect to backend server.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div>
      <div className="page-header">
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
          Enrollment
        </span>
        <h1>Register Face</h1>
        <p>Enroll a new user into the facial recognition database — works even when the security system is OFF.</p>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: '1.5rem' }}>
        <div className="glass-panel">
          <h3 style={{ marginBottom: '1.25rem' }}>User Profile</h3>

          {status.message && (
            <div style={{
              padding: '0.85rem 1rem',
              marginBottom: '1.25rem',
              borderRadius: '8px',
              backgroundColor: status.type === 'error' ? 'rgba(220, 38, 38, 0.12)' : 'rgba(22, 163, 74, 0.12)',
              border: `1px solid ${status.type === 'error' ? 'rgba(220, 38, 38, 0.35)' : 'rgba(22, 163, 74, 0.35)'}`,
              color: status.type === 'error' ? 'var(--danger-color)' : 'var(--success-color)',
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem',
              fontSize: '0.9rem',
              fontWeight: 600
            }}>
              {status.type === 'error' ? <AlertCircle size={18} /> : <Check size={18} />}
              <span>{status.message}</span>
            </div>
          )}

          <form onSubmit={handleSubmit}>
            <div className="input-group">
              <label>User ID *</label>
              <input type="text" name="user_id" required value={formData.user_id} onChange={handleInputChange} placeholder="e.g., USR-101" />
            </div>
            <div className="input-group">
              <label>Full Name *</label>
              <input type="text" name="name" required value={formData.name} onChange={handleInputChange} placeholder="e.g., Alice Smith" />
            </div>
            <div className="input-group">
              <label>Email Address</label>
              <input type="email" name="email" value={formData.email} onChange={handleInputChange} placeholder="alice@example.com" />
            </div>

            <button
              type="submit"
              className="btn btn-success"
              style={{ width: '100%', justifyContent: 'center', marginTop: '0.5rem' }}
              disabled={isSubmitting || capturedImages.length === 0}
            >
              {isSubmitting ? 'Extracting Embeddings & Saving...' : <><Upload size={18} /> Register User to Database</>}
            </button>
          </form>
        </div>

        <div className="glass-panel">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
            <h3 style={{ margin: 0 }}>Camera &amp; Face Snapshots</h3>
            <span className="badge" style={{ background: 'var(--accent-light)', color: 'var(--primary-color)' }}>
              {capturedImages.length}/3 Photos
            </span>
          </div>

          <div style={{ width: '100%', height: '260px', backgroundColor: '#1e293b', borderRadius: '12px', overflow: 'hidden', marginBottom: '1rem', border: '1px solid var(--border-color)', display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
            {!streamError ? (
              <img
                src={`http://localhost:8000/api/video/stream?mode=register&t=${streamKey}`}
                alt="Registration Feed"
                style={{ width: '100%', height: '100%', objectFit: 'contain' }}
                onLoad={() => setStreamError(false)}
                onError={() => setStreamError(true)}
              />
            ) : (
              <div style={{ textAlign: 'center', padding: '1.25rem', color: '#94a3b8' }}>
                <Camera size={32} style={{ opacity: 0.45, marginBottom: '0.5rem' }} />
                <div style={{ fontSize: '0.88rem', marginBottom: '0.75rem' }}>Preview unavailable or backend offline</div>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ fontSize: '0.8rem', padding: '0.4rem 0.9rem' }}
                  onClick={() => {
                    setStreamError(false);
                    setStreamKey(Date.now());
                  }}
                >
                  <RefreshCw size={14} /> Retry Preview
                </button>
              </div>
            )}
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            onChange={handleFileUpload}
            style={{ display: 'none' }}
          />

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.65rem', marginBottom: '1rem' }}>
            <button
              type="button"
              className="btn"
              onClick={captureImage}
              style={{ justifyContent: 'center' }}
              disabled={isCapturing || capturedImages.length >= 3}
            >
              <Camera size={16} /> {isCapturing ? 'Capturing...' : `Capture (${capturedImages.length}/3)`}
            </button>

            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => fileInputRef.current && fileInputRef.current.click()}
              style={{ justifyContent: 'center', border: '1px solid var(--border-color)' }}
              disabled={capturedImages.length >= 3}
            >
              <ImagePlus size={16} /> Upload Photo
            </button>
          </div>

          <div style={{ display: 'flex', gap: '0.75rem', overflowX: 'auto', paddingBottom: '0.25rem' }}>
            {capturedImages.map((item, index) => (
              <div key={index} style={{ position: 'relative', width: '80px', height: '80px', flexShrink: 0, borderRadius: '8px', overflow: 'hidden', border: '1px solid var(--primary-color)' }}>
                <img src={item.previewUrl} alt={`capture-${index}`} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                <button
                  type="button"
                  onClick={() => removeImage(index)}
                  style={{ position: 'absolute', top: '4px', right: '4px', background: 'rgba(220,38,38,0.9)', color: 'white', border: 'none', borderRadius: '4px', width: '20px', height: '20px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                >
                  <Trash2 size={12} />
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

export default Registration;
