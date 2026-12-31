export type CaseStatus = "not-run" | "passed" | "failed";
export type Priority = "low" | "medium" | "high";

export type TestCase = {
  id: string;
  title: string;
  module: string;
  release: string;
  steps: string;
  expectedResult: string;
  priority: Priority;
  status: CaseStatus;
  createdAt: string;
  updatedAt: string;
};

export type CaseInput = Pick<
  TestCase,
  "title" | "module" | "release" | "steps" | "expectedResult" | "priority"
>;
