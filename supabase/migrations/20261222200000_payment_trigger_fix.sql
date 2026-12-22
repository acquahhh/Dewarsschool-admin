-- Fix: recording a payment failed with  invalid input syntax for type numeric: "t"
-- apply_payment_to_bill() stored a true/false check in a numeric variable, and its
-- tuition_status CASE produced text instead of the bill_status_t enum.
CREATE OR REPLACE FUNCTION public.apply_payment_to_bill()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_student uuid; v_outstanding boolean; v_any_paid boolean;
BEGIN
  IF NEW.bill_id IS NOT NULL THEN
    UPDATE public.bills
       SET amount_paid = COALESCE(amount_paid, 0) + NEW.amount
     WHERE id = NEW.bill_id
     RETURNING student_id INTO v_student;
  END IF;
  v_student := COALESCE(v_student, NEW.student_id);

  SELECT COALESCE(SUM(amount - amount_paid), 0) > 0,
         COALESCE(SUM(amount_paid), 0) > 0
    INTO v_outstanding, v_any_paid
    FROM public.bills WHERE student_id = v_student AND bill_type = 'tuition';

  UPDATE public.students SET tuition_status =
    (CASE WHEN v_outstanding THEN (CASE WHEN v_any_paid THEN 'partial' ELSE 'unpaid' END)
          ELSE 'paid' END)::public.bill_status_t
   WHERE id = v_student;

  RETURN NEW;
END $$;
