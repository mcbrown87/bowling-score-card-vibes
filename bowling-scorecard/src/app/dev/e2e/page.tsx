import { ScorecardQueryProvider } from '@/components/ScorecardQueryProvider';
import BowlingApp from '@/components/BowlingApp';

export default function E2EPage() {
  return (
    <main>
      <ScorecardQueryProvider>
        <BowlingApp />
      </ScorecardQueryProvider>
    </main>
  );
}
