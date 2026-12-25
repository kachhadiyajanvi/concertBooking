import React, { useState } from 'react';
import { X, AlertCircle, UserPlus } from 'lucide-react';
import { api } from '../lib/api.js';

export function AuthModal({ onClose, onAuthenticated, currentUser }) {
  const [mode, setMode] = useState('guest');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      let result;
      if (mode === 'guest') {
        result = await api.guestSession(name, email);
      } else if (mode === 'register') {
        result = await api.register({ name, email, password });
      } else {
        result = await api.login({ email, password });
      }
      onAuthenticated(result);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h2>{currentUser ? 'Switch or Create Buyer' : 'Continue to StagePass'}</h2>
            <p>
              Use a guest pass for instant booking, or open a second tab with a different buyer to
              test live seat contention.
            </p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <div className="auth-tabs">
          <button
            className={`auth-tab ${mode === 'guest' ? 'active' : ''}`}
            onClick={() => {
              setMode('guest');
              setError('');
            }}
          >
            Guest Pass
          </button>
          <button
            className={`auth-tab ${mode === 'login' ? 'active' : ''}`}
            onClick={() => {
              setMode('login');
              setError('');
            }}
          >
            Sign In
          </button>
          <button
            className={`auth-tab ${mode === 'register' ? 'active' : ''}`}
            onClick={() => {
              setMode('register');
              setError('');
            }}
          >
            Register
          </button>
        </div>

        {error && (
          <div className="alert alert-error">
            <AlertCircle size={16} style={{ flexShrink: 0 }} />
            <span>{error}</span>
          </div>
        )}

        <form className="form-grid" onSubmit={handleSubmit}>
          {(mode === 'guest' || mode === 'register') && (
            <div className="field">
              <label>{mode === 'guest' ? 'Display Name (optional)' : 'Full Name'}</label>
              <input
                type="text"
                placeholder="e.g. Aarav Mehta"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required={mode === 'register'}
              />
            </div>
          )}

          <div className="field">
            <label>{mode === 'guest' ? 'Email for Ticket Receipt (optional)' : 'Email'}</label>
            <input
              type="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required={mode !== 'guest'}
            />
          </div>

          {mode !== 'guest' && (
            <div className="field">
              <label>Password</label>
              <input
                type="password"
                placeholder={mode === 'register' ? 'At least 6 characters' : 'Your password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>
          )}

          <button type="submit" className="btn btn-primary btn-full" disabled={loading}>
            <UserPlus size={15} />
            {loading
              ? 'Connecting...'
              : mode === 'guest'
                ? 'Start Booking as Guest'
                : mode === 'register'
                  ? 'Create Account'
                  : 'Sign In'}
          </button>
        </form>
      </div>
    </div>
  );
}
