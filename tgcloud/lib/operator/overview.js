import { listBuildingsWithApartments } from '../store/adminOverview.js';

export async function listAdminBuildings() {
  return listBuildingsWithApartments();
}
