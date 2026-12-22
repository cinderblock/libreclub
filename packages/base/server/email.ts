export interface OutgoingEmail {
  to: string;
  subject: string;
  text: string;
}

export interface EmailSender {
  send(email: OutgoingEmail): Promise<void>;
}

export class CloudflareEmailSender implements EmailSender {
  constructor(
    private readonly binding: SendEmail,
    private readonly from: { name: string; email: string },
  ) {}

  async send(email: OutgoingEmail) {
    await this.binding.send({ ...email, from: this.from });
  }
}
