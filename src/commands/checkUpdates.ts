import { UpdateService } from '../services/updateService';

export async function runCheckUpdatesCommand(updateService: UpdateService): Promise<void> {
  await updateService.checkAndPrompt(true);
}
