export const STUDENT_PROFILE_FIELDS = [
  { key: "joinedOn", label: "입관 날짜", type: "date", maxLength: 10 },
  { key: "guardianName", label: "보호자 이름", type: "text", maxLength: 100 },
  { key: "guardianPhone", label: "보호자 전화번호", type: "tel", maxLength: 50 },
  { key: "address", label: "주소", type: "text", maxLength: 500 },
  { key: "memo", label: "메모 사항", type: "textarea", maxLength: 3000 },
  { key: "fee", label: "월 수강료", type: "number", maxLength: 9, min: 0, max: 999999999 },
  { key: "dueDay", label: "매월 납부일", type: "number", maxLength: 2, min: 1, max: 31 },
  { key: "tcon", label: "티콘 아이디", type: "text", maxLength: 100 },
] as const;

export type StudentProfile = Record<typeof STUDENT_PROFILE_FIELDS[number]["key"], string>;

export const EMPTY_STUDENT_PROFILE: StudentProfile = {
  joinedOn: "", guardianName: "", guardianPhone: "", address: "", memo: "", fee: "", dueDay: "", tcon: "",
};

export const STUDENT_PROFILE_API = "/api/field-trips/student-profile";
