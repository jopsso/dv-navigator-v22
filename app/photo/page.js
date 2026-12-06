import { redirect } from 'next/navigation';

export default function PhotoRoute() {
  redirect('/?open=photo-check');
}
