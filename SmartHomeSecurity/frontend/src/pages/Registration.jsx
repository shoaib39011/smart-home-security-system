import React, { useState } from 'react';
import { Camera, Upload, AlertCircle, Check, Trash2 } from 'lucide-react';

const Registration = () => {
  const [capturedImages, setCapturedImages] = useState([]);
  const [formData, setFormData] = useState({ user_id: '', name: '', email: '' });
  const [status, setStatus] = useState({ type: '', message: '' });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isCapturing, setIsCapturing] = useState(false);

  const captureImage = async () => {
    if (capturedImages.length >= 3) return;

    setIsCapturing(true);
    setStatus({ type: '', message: '' });

    try {
      const res = await fetch('http://localhost:8000/api/video/snapshot');
      if (!res.ok) {
        let detail = 'Camera snapshot failed. Ensure system is ON and camera stream is active.';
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
      setStatus({ type: 'error', message: 'Please capture at least one image before registering.' });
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
        
        // Clean up preview URLs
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
        <h1>Register Face</h1>
        <p>Enroll a new user into the facial recognition database.</p>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '2rem' }}>
        <div className="glass-panel">
          <h3 style={{ marginBottom: '1.5rem' }}>User Profile</h3>
          
          {status.message && (
            <div style={{ 
              padding: '1rem', 
              marginBottom: '1.5rem', 
              borderRadius: '8px',
              backgroundColor: status.type === 'error' ? 'rgba(239, 68, 68, 0.2)' : 'rgba(16, 185, 129, 0.2)',
              color: status.type === 'error' ? 'var(--danger-color)' : 'var(--success-color)',
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem',
              fontSize: '0.9rem'
            }}>
              {status.type === 'error' ? <AlertCircle size={20}/> : <Check size={20}/>}
              {status.message}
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
            
            <button type="submit" className="btn btn-success" style={{ width: '100%', justifyContent: 'center', marginTop: '1rem' }} disabled={isSubmitting || capturedImages.length === 0}>
              {isSubmitting ? 'Extracting Embeddings & Saving...' : <><Upload size={18}/> Register User to Database</>}
            </button>
          </form>
        </div>

        <div className="glass-panel">
          <h3 style={{ marginBottom: '1.5rem' }}>Camera & Face Snapshots</h3>
          
          <div style={{ width: '100%', height: '260px', backgroundColor: '#000', borderRadius: '12px', overflow: 'hidden', marginBottom: '1rem', border: '1px solid var(--border-color)', display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
            <img 
              src="http://localhost:8000/api/video/stream" 
              alt="Registration Feed"
              style={{ width: '100%', height: '100%', objectFit: 'contain' }}
              onError={(e) => {
                 e.target.style.display = 'none';
              }}
            />
          </div>

          <button 
            type="button" 
            className="btn" 
            onClick={captureImage} 
            style={{ width: '100%', justifyContent: 'center', marginBottom: '1rem' }} 
            disabled={isCapturing || capturedImages.length >= 3}
          >
            <Camera size={18}/> {isCapturing ? 'Capturing Snapshot...' : `Capture Face Photo (${capturedImages.length}/3)`}
          </button>
          
          <div style={{ display: 'flex', gap: '0.75rem', overflowX: 'auto', paddingBottom: '0.5rem' }}>
            {capturedImages.map((item, index) => (
              <div key={index} style={{ position: 'relative', width: '80px', height: '80px', flexShrink: 0, borderRadius: '8px', overflow: 'hidden', border: '1px solid var(--primary-color)' }}>
                <img src={item.previewUrl} alt={`capture-${index}`} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                <button 
                  type="button" 
                  onClick={() => removeImage(index)} 
                  style={{ position: 'absolute', top: '4px', right: '4px', background: 'rgba(239,68,68,0.85)', color: 'white', border: 'none', borderRadius: '4px', width: '20px', height: '20px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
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
