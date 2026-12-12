import { SubmissionController } from '../providers/submissionController';
import { SubmissionViewProvider } from '../providers/submissionViewProvider';

export async function runManageExclusionsCommand(
  controller: SubmissionController,
  viewProvider: SubmissionViewProvider
): Promise<void> {
  await controller.refreshFiles();
  await viewProvider.open('files', true);
}
