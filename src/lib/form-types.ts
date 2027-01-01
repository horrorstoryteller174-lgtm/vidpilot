export interface FormState {
  ok: boolean;
  message: string;
  ts: number;
}

export const initialFormState: FormState = {
  ok: false,
  message: "",
  ts: 0,
};
