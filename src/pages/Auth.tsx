import { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { toast } from 'sonner';
import { TrendingUp, Mail, MailCheck, Lock, User, ArrowLeft, RefreshCw } from 'lucide-react';

export default function Auth() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [showForgotPassword, setShowForgotPassword] = useState(false);
  const [pendingVerificationEmail, setPendingVerificationEmail] = useState<string | null>(null);
  const { user, isEmailVerified, signIn, signUp, signOut, resetPassword, resendConfirmationEmail } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const nextParam = searchParams.get('next');
  const nextPath = nextParam && nextParam.startsWith('/') && !nextParam.startsWith('//') ? nextParam : '/app';
  const verificationModeRequested = searchParams.get('mode') === 'verify-email';
  const verificationEmail = pendingVerificationEmail || user?.email || email || null;
  const showVerificationPrompt = !showForgotPassword && (
    (Boolean(user) && !isEmailVerified) ||
    Boolean(pendingVerificationEmail) ||
    (verificationModeRequested && Boolean(user?.email))
  );

  useEffect(() => {
    if (user && isEmailVerified) {
      navigate(nextPath);
    }
  }, [user, isEmailVerified, navigate, nextPath]);

  useEffect(() => {
    if (user?.email && !isEmailVerified) {
      setPendingVerificationEmail(current => current ?? user.email ?? null);
    }
  }, [user, isEmailVerified]);

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) {
      toast.error('Please enter email and password');
      return;
    }
    
    setIsLoading(true);
    const { error, user: signedInUser } = await signIn(email, password);
    setIsLoading(false);
    
    if (error) {
      if (error.message.includes('Invalid login credentials')) {
        toast.error('Invalid email or password');
      } else if (error.message.toLowerCase().includes('email not confirmed')) {
        setPendingVerificationEmail(email);
        toast.error('Confirm your email before signing in.');
      } else {
        toast.error(error.message);
      }
    } else {
      if (!signedInUser?.email_confirmed_at) {
        setPendingVerificationEmail(signedInUser?.email ?? email);
        toast.error('Confirm your email before using the app.');
        return;
      }

      toast.success('Welcome back!');
      navigate(nextPath);
    }
  };

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) {
      toast.error('Please enter email and password');
      return;
    }
    if (password.length < 6) {
      toast.error('Password must be at least 6 characters');
      return;
    }
    
    setIsLoading(true);
    const { error, session, user: createdUser } = await signUp(email, password, displayName);
    setIsLoading(false);
    
    if (error) {
      if (error.message.includes('already registered')) {
        toast.error('This email is already registered. Please sign in instead.');
      } else {
        toast.error(error.message);
      }
    } else {
      if (!session || !createdUser?.email_confirmed_at) {
        setPendingVerificationEmail(createdUser?.email ?? email);
        setPassword('');
        toast.success('Account created. Check your email to confirm it before signing in.');
        return;
      }

      toast.success('Account created successfully!');
      navigate(nextPath);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email) {
      toast.error('Please enter your email address');
      return;
    }

    setIsLoading(true);
    const { error } = await resetPassword(email);
    setIsLoading(false);

    if (error) {
      toast.error(error.message);
    } else {
      toast.success('Password reset link sent! Check your email.');
      setShowForgotPassword(false);
    }
  };

  const handleResendConfirmation = async () => {
    if (!verificationEmail) {
      toast.error('Enter your email address first.');
      return;
    }

    setIsResending(true);
    const { error } = await resendConfirmationEmail(verificationEmail);
    setIsResending(false);

    if (error) {
      toast.error(error.message);
    } else {
      toast.success('Confirmation email sent. Check your inbox.');
    }
  };

  const handleUseDifferentEmail = async () => {
    if (user && !isEmailVerified) {
      await signOut();
    }

    setPendingVerificationEmail(null);
    setShowForgotPassword(false);
    setEmail('');
    setPassword('');
  };

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4">
      {/* Background elements */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <div className="absolute top-1/4 left-1/4 w-96 h-96 bg-primary/5 rounded-full blur-3xl" />
        <div className="absolute bottom-1/4 right-1/4 w-96 h-96 bg-accent/5 rounded-full blur-3xl" />
      </div>
      
      <Card className="w-full max-w-md relative z-10 border-border/50 bg-card/80 backdrop-blur-sm">
        <CardHeader className="text-center space-y-4">
          <div className="flex items-center justify-center gap-2">
            <div className="p-2 rounded-xl bg-primary/10">
              {showVerificationPrompt ? (
                <MailCheck className="h-8 w-8 text-primary" />
              ) : (
                <TrendingUp className="h-8 w-8 text-primary" />
              )}
            </div>
          </div>
          <div>
            <CardTitle className="text-2xl font-bold">
              {showVerificationPrompt ? 'Confirm your email' : 'FPL Predictor'}
            </CardTitle>
            <CardDescription>
              {showVerificationPrompt
                ? 'Email confirmation is required before you can use the app.'
                : 'Sign in to access your predictions and team analysis'}
            </CardDescription>
          </div>
        </CardHeader>
        
        <CardContent>
          {showVerificationPrompt ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-border/60 bg-muted/40 p-4 text-sm text-muted-foreground">
                <p className="font-medium text-foreground">Check your inbox</p>
                <p className="mt-1">
                  We sent a confirmation link to{' '}
                  <span className="font-medium text-foreground">{verificationEmail || 'your email address'}</span>.
                </p>
                <p className="mt-2">
                  Open that link, then return here. You will only be allowed into the site after the email is confirmed.
                </p>
              </div>

              <Button type="button" className="w-full" onClick={handleResendConfirmation} disabled={isResending || !verificationEmail}>
                <RefreshCw className={isResending ? 'mr-2 h-4 w-4 animate-spin' : 'mr-2 h-4 w-4'} />
                {isResending ? 'Sending confirmation...' : 'Resend confirmation email'}
              </Button>

              <Button type="button" variant="outline" className="w-full" onClick={handleUseDifferentEmail}>
                Use a different email
              </Button>

              {!user ? (
                <button
                  type="button"
                  onClick={() => setPendingVerificationEmail(null)}
                  className="mx-auto flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground transition-colors"
                >
                  <ArrowLeft className="h-4 w-4" />
                  Back to sign in
                </button>
              ) : null}
            </div>
          ) : showForgotPassword ? (
            <div>
              <button
                type="button"
                onClick={() => setShowForgotPassword(false)}
                className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground mb-4 transition-colors"
              >
                <ArrowLeft className="h-4 w-4" />
                Back to sign in
              </button>
              <form onSubmit={handleForgotPassword} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="reset-email">Email</Label>
                  <div className="relative">
                    <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <Input
                      id="reset-email"
                      type="email"
                      placeholder="you@example.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="pl-10"
                      required
                    />
                  </div>
                  <p className="text-xs text-muted-foreground">
                    We'll send a password reset link to this email
                  </p>
                </div>
                <Button type="submit" className="w-full" disabled={isLoading}>
                  {isLoading ? 'Sending...' : 'Send Reset Link'}
                </Button>
              </form>
            </div>
          ) : (
            <Tabs defaultValue="signin" className="w-full">
              <TabsList className="grid w-full grid-cols-2 mb-6">
                <TabsTrigger value="signin">Sign In</TabsTrigger>
                <TabsTrigger value="signup">Sign Up</TabsTrigger>
              </TabsList>
              
              <TabsContent value="signin">
                <form onSubmit={handleSignIn} className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="signin-email">Email</Label>
                    <div className="relative">
                      <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                      <Input
                        id="signin-email"
                        type="email"
                        placeholder="you@example.com"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="pl-10"
                        required
                      />
                    </div>
                  </div>
                  
                  <div className="space-y-2">
                    <Label htmlFor="signin-password">Password</Label>
                    <div className="relative">
                      <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                      <Input
                        id="signin-password"
                        type="password"
                        placeholder="••••••••"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="pl-10"
                        required
                      />
                    </div>
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => setShowForgotPassword(true)}
                      className="text-sm text-primary hover:underline"
                    >
                      Forgot password?
                    </button>
                  </div>
                  
                  <Button type="submit" className="w-full" disabled={isLoading}>
                    {isLoading ? 'Signing in...' : 'Sign In'}
                  </Button>
                </form>
              </TabsContent>
              
              <TabsContent value="signup">
                <form onSubmit={handleSignUp} className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="signup-name">Display Name (optional)</Label>
                    <div className="relative">
                      <User className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                      <Input
                        id="signup-name"
                        type="text"
                        placeholder="Your name"
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        className="pl-10"
                      />
                    </div>
                  </div>
                  
                  <div className="space-y-2">
                    <Label htmlFor="signup-email">Email</Label>
                    <div className="relative">
                      <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                      <Input
                        id="signup-email"
                        type="email"
                        placeholder="you@example.com"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="pl-10"
                        required
                      />
                    </div>
                  </div>
                  
                  <div className="space-y-2">
                    <Label htmlFor="signup-password">Password</Label>
                    <div className="relative">
                      <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                      <Input
                        id="signup-password"
                        type="password"
                        placeholder="••••••••"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="pl-10"
                        required
                        minLength={6}
                      />
                    </div>
                    <p className="text-xs text-muted-foreground">At least 6 characters</p>
                  </div>
                  
                  <Button type="submit" className="w-full" disabled={isLoading}>
                    {isLoading ? 'Creating account...' : 'Create Account'}
                  </Button>
                </form>
              </TabsContent>
            </Tabs>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
