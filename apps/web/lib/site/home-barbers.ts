import type { PublicSite } from '@point/shared';

import { HOME_BARBERS } from '../../components/site/BarbersSection';
import { getBarbers } from './loaders';

/** The barbers of the home page: none, and no API call, while the owner keeps *Show barbers* off. */
export async function homeBarbers(site: PublicSite) {
  return site.toggles.show_barbers ? (await getBarbers({ limit: HOME_BARBERS })).items : [];
}
