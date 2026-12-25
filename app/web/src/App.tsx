import { Routes, Route, Navigate, useNavigate } from 'react-router-dom';
import { CatalogPage } from './pages/CatalogPage';
import { signInWithGoogle, signOutUser } from './lib/auth';
import { syncMyProfile } from './data/userProfile';
import { useAuth } from './hooks/useAuth';
import { useReadings } from './hooks/useReadings';
import { BingoBoard } from './components/BingoBoard';
import { useActiveChallenge } from './challenge/ChallengeContext';
import { ChallengeProvider } from './challenge/ChallengeProvider';
import { ChallengeLayout } from './challenge/ChallengeLayout';
import { ChallengeResolver } from './challenge/ChallengeResolver';
import { ChallengeListPage } from './pages/ChallengeListPage';
import { CreateChallengePage } from './pages/CreateChallengePage';
import { LandingPage } from './pages/LandingPage';
import { JoinChallengePage } from './pages/JoinChallengePage';
import { MembersPage } from './pages/MembersPage';
import { ChallengeSettingsPage } from './pages/ChallengeSettingsPage';
import { MyBooksPage } from './pages/MyBooksPage';
import { UserBooksPage } from './pages/UserBooksPage';
import { LeaderboardPage } from './pages/LeaderboardPage';
import { LibraryPage } from './pages/LibraryPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { StagingBanner } from './components/StagingBanner';
import { EmulatorSignIn } from './components/EmulatorSignIn';
import { isEmulator } from './lib/firebase';
import { FeedbackModal } from './components/FeedbackModal';
import { AppShell, SkipLink } from './shell/AppShell';
import { log } from '@bookbingo/lib-util';
import { useEffect, useState, useCallback } from 'react';

const isStaging = import.meta.env.MODE === 'staging';

function BoardRoute({ userId }: { userId: string }) {
  const { challenge } = useActiveChallenge();
  const { readings } = useReadings(challenge.id, userId);
  return <BingoBoard readings={readings} />;
}

function SignedInRoutes({ userId }: { userId: string }) {
  return (
    <Routes>
      <Route path="/" element={<ChallengeResolver />} />
      <Route path="/challenges" element={<ChallengeListPage />} />
      <Route path="/challenges/new" element={<CreateChallengePage />} />
      <Route path="/challenges/join" element={<JoinChallengePage />} />

      <Route path="/c/:challengeId" element={<ChallengeLayout />}>
        <Route index element={<MyBooksPage userId={userId} />} />
        <Route path="reading-list" element={<Navigate to=".." replace />} />
        <Route path="board" element={<BoardRoute userId={userId} />} />
        <Route
          path="leaderboard"
          element={<LeaderboardPage userId={userId} />}
        />
        <Route path="library" element={<LibraryPage />} />
        <Route path="members" element={<MembersPage />} />
        <Route path="settings" element={<ChallengeSettingsPage />} />
        <Route
          path="users"
          element={<Navigate to="../leaderboard" replace />}
        />
        <Route path="users/:userId" element={<UserBooksPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>

      {/*
        The pre-challenge paths. They carry no challenge, so they go through
        the resolver rather than guessing one.
      */}
      <Route path="/reading-list" element={<Navigate to="/" replace />} />
      <Route path="/board" element={<Navigate to="/" replace />} />
      <Route path="/leaderboard" element={<Navigate to="/" replace />} />
      <Route path="/library" element={<Navigate to="/" replace />} />
      <Route path="/users/*" element={<Navigate to="/" replace />} />

      {import.meta.env.DEV && (
        <Route path="/catalog" element={<CatalogPage />} />
      )}

      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}

function App() {
  const { user, loading, error } = useAuth();
  const navigate = useNavigate();
  const [isFeedbackOpen, setIsFeedbackOpen] = useState(false);

  const handleSignOut = async () => {
    try {
      await signOutUser();
      navigate('/', { replace: true });
    } catch (err) {
      log.error('Sign out error:', err);
    }
  };

  const handleCloseFeedback = useCallback(() => setIsFeedbackOpen(false), []);

  useEffect(() => {
    if (user) {
      syncMyProfile().catch((err) => {
        log.error('save user error:', err);
      });
    }
  }, [user]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-surface">
        <div className="text-on-surface-variant">Loading...</div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-surface">
        <div className="text-error">Error: {error.message}</div>
      </div>
    );
  }

  return (
    <ChallengeProvider enabled={user !== null}>
      <div className={`min-h-screen bg-surface${isStaging ? ' pt-8' : ''}`}>
        {isStaging && <StagingBanner />}
        <SkipLink />
        {user ? (
          <AppShell
            user={user}
            onFeedback={() => setIsFeedbackOpen(true)}
            onSignOut={handleSignOut}
            offsetTop={isStaging}
          >
            <SignedInRoutes userId={user.uid} />
          </AppShell>
        ) : (
          <LandingPage signIn={signInWithGoogle}>
            {isEmulator && <EmulatorSignIn />}
          </LandingPage>
        )}
        <FeedbackModal isOpen={isFeedbackOpen} onClose={handleCloseFeedback} />
      </div>
    </ChallengeProvider>
  );
}

export default App;
