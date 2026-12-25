import React, { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';

interface LoginViewProps {
  initialMode?: 'signin' | 'signup';
  onOpenCustomerApp: () => void;
  onAuthenticated: () => void;
  onBackHome: () => void;
}

export const LoginView: React.FC<LoginViewProps> = ({
  initialMode = 'signin',
  onOpenCustomerApp,
  onAuthenticated,
  onBackHome,
}) => {
  const [mode, setMode] = useState<'signin' | 'signup'>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password.trim()) {
      setNotice('Please enter your email and password.');
      return;
    }
    onAuthenticated();
  };

  return (
    <div className="min-h-screen bg-[#f4f5fb] flex flex-col">
      <div className="bg-white border-b border-[#e5e7f0] py-2.5 px-4 text-center text-xs text-[#151c27]">
        Looking for a salon appointment?{' '}
        <button
          type="button"
          onClick={onOpenCustomerApp}
          className="font-bold text-[#5b21b6] hover:underline"
        >
          Open Nexora Customer App
        </button>
      </div>

      <div className="flex-1 flex items-center justify-center p-4">
        <div className="w-full max-w-[440px] rounded-2xl bg-white border border-[#e5e7f0] shadow-sm p-7">
          <div className="text-xs font-bold tracking-wider uppercase text-[#525b6c]">
            NEXORA · Salon OS
          </div>
          <h1 className="nx-heading text-2xl font-bold text-[#151c27] mt-1">
            {mode === 'signin' ? 'Sign in to NEXORA Salon OS.' : 'Create your NEXORA account.'}
          </h1>
          <p className="text-xs text-[#525b6c] mt-1.5 leading-relaxed">
            Sign in to access your existing salon website, team and business information across devices.
          </p>

          <div className="flex items-center gap-2 mt-5 mb-5">
            <button
              type="button"
              onClick={() => setMode('signin')}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition ${
                mode === 'signin'
                  ? 'bg-[#b8004d] text-white'
                  : 'bg-white border border-[#dce0ec] text-[#151c27]'
              }`}
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => setMode('signup')}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition ${
                mode === 'signup'
                  ? 'bg-[#b8004d] text-white'
                  : 'bg-white border border-[#dce0ec] text-[#151c27]'
              }`}
            >
              Sign up
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-[#151c27] mb-1.5">Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="owner@yoursalon.in"
                className="w-full h-10 rounded-xl border border-[#d6d9e6] px-3 text-sm focus:outline-hidden focus:border-[#b8004d]"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-semibold text-[#151c27]">Password</label>
                <span className="text-xs font-semibold text-[#5b21b6]">Demo workspace ready</span>
              </div>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                  className="w-full h-10 rounded-xl border border-[#d6d9e6] pl-3 pr-10 text-sm focus:outline-hidden focus:border-[#b8004d]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label="Toggle password visibility"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#525b6c]"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {notice && <p className="text-xs text-red-600 font-medium">{notice}</p>}

            <button
              type="submit"
              className="w-full h-10 rounded-xl bg-linear-to-r from-[#88135b] to-[#b8004d] text-white text-sm font-bold hover:opacity-95 transition"
            >
              {mode === 'signin' ? 'Sign in' : 'Create account'}
            </button>
          </form>

          <div className="mt-5 pt-4 border-t border-[#eceef5] flex items-center justify-between text-xs text-[#525b6c]">
            <button type="button" onClick={onBackHome} className="hover:text-[#151c27] font-semibold">
              ← Back to Homepage
            </button>
            <button type="button" onClick={onAuthenticated} className="text-[#b8004d] font-bold hover:underline">
              Enter Owner Workspace →
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
