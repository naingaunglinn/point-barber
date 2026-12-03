import { Suspense } from 'react';

import { MyLeaveScreen } from './my-leave-screen';

// /me/leave — Me › My leave (add-leave-requests design D10): every signed-in employee, no code. The drawer
// is addressed in the query (`?drawer=leave:<id>`), so the screen renders inside a Suspense boundary.
export default function MyLeavePage() {
  return (
    <Suspense>
      <MyLeaveScreen />
    </Suspense>
  );
}
