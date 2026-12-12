import { SubmissionViewProvider } from '../providers/submissionViewProvider';

export async function runManageScreenshotsCommand(
  viewProvider: SubmissionViewProvider
): Promise<void> {
  await viewProvider.open('screenshots');
}
