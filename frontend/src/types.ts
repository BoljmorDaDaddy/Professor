export type Source = {
  id: string;
  type: string;
  title: string;
  publisher: string;
  url: string;
  locator: string;
  excerpt: string;
  retrieved_at: string;
  authors?: string[];
  edition?: string | null;
  isbn?: string | null;
};

export type Lesson = {
  title: string;
  summary: string;
  intuition: string;
  mechanism: string;
  formal: string;
  check_question: string;
  citation_ids: string[];
};

export type Visual = { mermaid: string; rationale: string };
export type Decision = { research_topic?: string; intent: string; rationale: string; concept?: string };
export type Lecture = {title:string; publisher:string; url:string; evidence_url:string; basis:string; notes:string[]};
export type TutorResult = {
  requested_activity?: string;
  lectures?: Lecture[];
  subject_id?: string;
  decision?: Decision;
  sources?: Source[];
  lesson?: Lesson;
  visual?: Visual;
};

export type TutorEvent = {
  run_id?: string;
  sequence?: number;
  type: string;
  agent?: string | null;
  payload: any;
  created_at?: string;
};
