import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Loader2, Send, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { db } from '@/lib/crm/db';

/** HR button that shows or hides a salary slip / offer letter in the employee's My HR. */
export function ShareToggle({ kind, id, shared }: { kind: 'salary' | 'offer'; id: string; shared: boolean }) {
  const qc = useQueryClient();
  const m = useMutation({
    mutationFn: () => db.setHrShare(kind, id, !shared),
    onSuccess: () => {
      toast.success(shared ? 'Hidden from employee' : 'Now visible in employee’s My HR');
      void qc.invalidateQueries({ queryKey: [kind === 'salary' ? 'salary' : 'offers'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <Button size="sm" variant={shared ? 'outline' : 'default'} disabled={m.isPending} onClick={() => m.mutate()}
      title={shared ? 'Employee can see this. Click to hide.' : 'Employee cannot see this yet.'}>
      {m.isPending ? <Loader2 className="size-4 animate-spin" /> : shared ? <Undo2 className="size-4" /> : <Send className="size-4" />}
      {shared ? 'Shared · Hide' : 'Send to My HR'}
    </Button>
  );
}
