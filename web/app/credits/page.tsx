import { Wordmark } from "@/components/chrome";

export const metadata = { title: "Photo credits" };
export default function Credits() {
  return <>
    <header className="site-header wrap"><Wordmark/></header>
    <main className="workspace wrap stack credits">
      <h1>Photo and video credits</h1>
      <p className="lead">Every photo and clip on this site comes from Pexels and is used under the Pexels license.</p>
      <p><a className="text-link" href="https://www.pexels.com/photo/photography-of-a-woman-using-laptop-1024403/">Recruiter at a laptop</a> by Andrea Piacquadio on Pexels.</p>
      <p><a className="text-link" href="https://www.pexels.com/photo/colleagues-shaking-each-other-s-hands-3184291/">Colleagues meeting</a> by fauxels on Pexels.</p>
      <p><a className="text-link" href="https://www.pexels.com/photo/man-wearing-his-headphone-in-front-of-his-laptop-7681302/">Man wearing headphones</a> by Mikhail Nilov on Pexels.</p>
      <p><a className="text-link" href="https://www.pexels.com/photo/man-people-woman-desk-7606028/">Candidate with headphones</a> by MART PRODUCTION on Pexels.</p>
      <p><a className="text-link" href="https://www.pexels.com/photo/woman-in-video-call-with-laptop-in-office-34225007/">Woman in Video Call with Laptop in Office</a> by Julio Lopez on Pexels.</p>
      <p><a className="text-link" href="https://www.pexels.com/video/7597598/">Woman having a virtual meeting</a> (video) by MART PRODUCTION on Pexels.</p>
      <p><a className="text-link" href="https://www.pexels.com/video/7661517/">Woman talking in a call</a> (video) on Pexels.</p>
      <p><a className="text-link" href="https://www.pexels.com/photo/12912109/">Woman talking on a video call</a> by Mizuno K on Pexels.</p>
      <p><a className="text-link" href="https://www.pexels.com/photo/6937857/">Man waving at his computer</a> on Pexels.</p>
      <p><a className="text-link" href="https://www.pexels.com/photo/6937693/">Young man talking on a webcam at home</a> by Diva Plavalaguna on Pexels.</p>
      <p><a className="text-link" href="https://www.pexels.com/photo/4126695/">Woman with headphones waving</a> by Ketut Subiyanto on Pexels.</p>
      <p><a className="text-link" href="https://www.pexels.com/license/">Pexels license</a></p>
    </main>
  </>;
}
