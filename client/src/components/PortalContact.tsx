import { useRef } from 'react';
import { Phone, X, ChevronDown } from 'lucide-react';

const branches = [
  ['Govindpuri', '7610608818'],
  ['Thatipur', '9425185777'],
  ['DD Nagar', '9826298143'],
  ['Anand Nagar', '9826581421'],
  ['Falka Bajar', '8962923421'],
];

export default function PortalContact() {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <section className="portal-contact" aria-label="Contact us">
      <div className="contact-title">Contact us</div>
      <button type="button" onClick={() => dialog.current?.showModal()} aria-haspopup="dialog">
        <Phone size={20} />
        Call a branch
        <ChevronDown size={17} />
      </button>
      <a href="https://www.instagram.com/kmjoptical.5/" target="_blank" rel="noopener noreferrer">
        <svg
          width="22"
          height="22"
          viewBox="0 0 24 24"
          fill="none"
          stroke="#cd2870"
          strokeWidth="2.2"
          aria-hidden="true"
        >
          <rect x="2" y="2" width="20" height="20" rx="6" />
          <circle cx="12" cy="12" r="4.5" />
          <circle cx="17.8" cy="6.2" r=".45" />
        </svg>
        Instagram
      </a>
      <a href="https://www.facebook.com/61597453957236/" target="_blank" rel="noopener noreferrer">
        <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="11" fill="#1877f2" />
          <path
            fill="white"
            d="M14 23v-8h2.8l.5-3.3H14V9.5c0-1.1.4-1.8 1.9-1.8H17V4.8c-5-.8-6.8 1.2-6.8 4.7v2.2H7.4V15h2.8v8Z"
          />
        </svg>
        Facebook
      </a>
      <dialog
        ref={dialog}
        aria-labelledby="branch-title"
        onClick={(e) => {
          if (e.target === e.currentTarget) dialog.current?.close();
        }}
      >
        <div>
          <header>
            <h3 id="branch-title">Call a branch</h3>
            <button type="button" aria-label="Close" onClick={() => dialog.current?.close()}>
              <X size={21} />
            </button>
          </header>
          {branches.map(([name, phone]) => (
            <a key={phone} href={'tel:+91' + phone}>
              <span>
                {name}
                <small>
                  +91 {phone.slice(0, 5)} {phone.slice(5)}
                </small>
              </span>
              <Phone size={20} />
            </a>
          ))}
        </div>
      </dialog>
    </section>
  );
}
