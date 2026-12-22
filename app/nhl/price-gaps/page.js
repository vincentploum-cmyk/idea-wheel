import { gateSport } from '@/lib/gate';
import Locked from '@/components/nhl/Locked';
import PriceGaps from '@/components/nhl/PriceGaps';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'NHL price gaps' };

export default async function PriceGapsPage() {
  const { user, admin } = await gateSport('/nhl/price-gaps');
  if (!admin) return <Locked email={user.email} />;
  return <PriceGaps email={user.email} />;
}
