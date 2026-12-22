export type Cls = { id: string; name: string };
export type Stu = {
  id: string;
  full_name: string;
  student_id: string;
  current_class_id: string | null;
  photo_url: string | null;
};
export type Sub = { id: string; name: string; code: string | null };

/** What every results tab needs to know about the current selection. */
export type ResultsCtx = {
  classId: string;
  className: string;
  trimester: string;
  year: string;
  students: Stu[];
  /** Subjects this user may enter scores for in the selected class. */
  subjects: Sub[];
  /** Every subject in the school. */
  allSubjects: Sub[];
  isAdmin: boolean;
  /** Text typed in the results search box; tabs only show matching students. */
  query: string;
  /** A student picked from the search, to open straight away. */
  focusStudentId: string | null;
};
