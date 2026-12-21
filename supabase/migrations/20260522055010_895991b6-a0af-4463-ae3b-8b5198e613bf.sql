
-- Seed subjects (idempotent)
INSERT INTO public.subjects (name, code)
SELECT v.name, v.code FROM (VALUES
  ('English Language','ENG'),
  ('Mathematics','MAT'),
  ('Integrated Science','SCI'),
  ('Social Studies','SOC'),
  ('Religious & Moral Education','RME'),
  ('Information & Communication Technology','ICT'),
  ('Creative Arts','ART'),
  ('French','FRE'),
  ('Physical Education','PE'),
  ('Ghanaian Language','GHL')
) AS v(name, code)
WHERE NOT EXISTS (SELECT 1 FROM public.subjects s WHERE s.code = v.code);

-- Attach the bill status trigger
DROP TRIGGER IF EXISTS trg_bills_status ON public.bills;
CREATE TRIGGER trg_bills_status
BEFORE INSERT OR UPDATE OF amount, amount_paid, due_date ON public.bills
FOR EACH ROW EXECUTE FUNCTION public.update_bill_status();

-- After a payment, bump the bill's amount_paid and sync the student's tuition_status
CREATE OR REPLACE FUNCTION public.apply_payment_to_bill()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_student uuid; v_outstanding numeric; v_any_paid boolean;
BEGIN
  IF NEW.bill_id IS NOT NULL THEN
    UPDATE public.bills
      SET amount_paid = COALESCE(amount_paid,0) + NEW.amount
      WHERE id = NEW.bill_id
      RETURNING student_id INTO v_student;
  ELSE
    v_student := NEW.student_id;
  END IF;

  SELECT COALESCE(SUM(amount - amount_paid),0) > 0,
         COALESCE(SUM(amount_paid),0) > 0
    INTO v_outstanding, v_any_paid
    FROM public.bills WHERE student_id = v_student AND bill_type = 'tuition';

  UPDATE public.students SET tuition_status =
    CASE WHEN v_outstanding THEN (CASE WHEN v_any_paid THEN 'partial' ELSE 'unpaid' END)
         ELSE 'paid' END
    WHERE id = v_student;

  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_payment_apply ON public.payments;
CREATE TRIGGER trg_payment_apply
AFTER INSERT ON public.payments
FOR EACH ROW EXECUTE FUNCTION public.apply_payment_to_bill();

-- Also sync tuition_status when a tuition bill is created/changed
CREATE OR REPLACE FUNCTION public.sync_tuition_on_bill()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_outstanding boolean; v_any_paid boolean;
BEGIN
  IF NEW.bill_type <> 'tuition' THEN RETURN NEW; END IF;
  SELECT COALESCE(SUM(amount - amount_paid),0) > 0,
         COALESCE(SUM(amount_paid),0) > 0
    INTO v_outstanding, v_any_paid
    FROM public.bills WHERE student_id = NEW.student_id AND bill_type = 'tuition';
  UPDATE public.students SET tuition_status =
    CASE WHEN v_outstanding THEN (CASE WHEN v_any_paid THEN 'partial' ELSE 'unpaid' END)
         ELSE 'paid' END
    WHERE id = NEW.student_id;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_bills_tuition_sync ON public.bills;
CREATE TRIGGER trg_bills_tuition_sync
AFTER INSERT OR UPDATE ON public.bills
FOR EACH ROW EXECUTE FUNCTION public.sync_tuition_on_bill();

-- Teachers may update student records (promote/repeat, photo)
DROP POLICY IF EXISTS "Staff update students" ON public.students;
CREATE POLICY "Staff update students" ON public.students
FOR UPDATE TO authenticated USING (is_staff(auth.uid())) WITH CHECK (is_staff(auth.uid()));

-- Teachers may update their own teacher profile (photo etc.)
DROP POLICY IF EXISTS "Teachers update own profile" ON public.teachers;
CREATE POLICY "Teachers update own profile" ON public.teachers
FOR UPDATE TO authenticated USING (user_id = auth.uid() OR is_admin(auth.uid()))
WITH CHECK (user_id = auth.uid() OR is_admin(auth.uid()));
