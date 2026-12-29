# KMJ WhatsApp templates and activation

The English templates have been submitted. Do not recreate them. In [WhatsApp Manager](https://business.facebook.com/wa/manage/message-templates/), select the KMJ account and open Message templates. Search by the exact name below. An approved template can still be paused or disabled by Meta. Review the category and status before activation.

## Activate in KMJ

1. Open [WhatsApp → Templates](https://kmjoptical.onrender.com/#/communications?tab=templates) as an owner. Settings affect every branch. Leave the existing `kmj_order_confirmation` in place until both new sign-in templates are approved and the API is deployed.
2. Select **Verify & enable login** to check `kmj_portal_login` directly with Meta and allow customer requests. It also needs the main sending switch on and the emergency stop off.
3. Under **Order confirmed**, expand **Portal template · kmj_order_portal**. Review the example and select **Verify & use portal template**. This replaces the mapping on the existing confirmation rule immediately. It does not send a test or resend completed orders. To restore the original template, edit the mapping to `kmj_order_confirmation`, English `en`, the same two fields and verified status.
4. For the remaining messages, use **Verify approval** when the current name matches, or expand the portal template and use **Verify & use portal template**. Pending or mismatched templates fail verification without overwriting the working mapping.
5. In [WhatsApp → Automation](https://kmjoptical.onrender.com/#/communications?tab=automation), enable only the events wanted. Start with one authorized test order. Check **Messages** for delivery, open the link on that phone, request a code and check the order number. A provider submission alone does not establish delivery. Each delivered template may cost money. Confirmations can run around the clock. Other automated order and payment messages follow the worker schedule. Customer-requested login codes are immediate.
6. Leave draft updates off to make confirmation the first order message. Reminders use separate rules, initially 7 and 14 days from billing. They run for eligible outstanding bills scheduled while a rule is enabled. Paid or cancelled bills are skipped. Publish a current branch offer before manually starting an announcement. Marketing requires separate opt-in.

## Template directory

All utility and marketing buttons open the [shared KMJ portal](https://kmjoptical.onrender.com/?portal=1). After sign-in the customer selects Orders, Purchases or Help. Buttons do not carry customer identifiers. The footer explains how to opt out. The app supplies the numbered values in the order shown.

### Order created · `kmj_order_draft`

**Order draft saved**

Hello {{1}}, we saved draft {{2}} at KMJ Optical. It is awaiting confirmation. Contact the store if any details need changing.

KMJ Optical • Reply STOP to opt out

Button **Open portal** · Example values Asha Sharma / ORD-42AB1270

### Order confirmed · `kmj_order_portal`

**Order confirmed**

Hello {{1}}, KMJ Optical has confirmed your order {{2}}. Track its progress in the customer portal using the name on your bill and your registered mobile number.

KMJ Optical • Reply STOP to opt out

Button **Open portal** · Example values Asha Sharma / ORD-42AB1270

### Order processing · `kmj_order_processing`

**In the lab**

Hello {{1}}, our lab is preparing order {{2}}. You can check its progress in your KMJ Optical portal.

KMJ Optical • Reply STOP to opt out

Button **Track order** · Example values Asha Sharma / ORD-42AB1270

### Order ready · `kmj_order_ready`

**Your order is ready**

Hello {{1}}, order {{2}} is ready. Open the KMJ Optical portal to check the order or contact your store about collection or delivery.

KMJ Optical • Reply STOP to opt out

Button **View order** · Example values Asha Sharma / ORD-42AB1270

### Order delivered · `kmj_order_delivered`

**Order delivered**

Hello {{1}}, we marked order {{2}} as delivered. If you have not received it, please contact KMJ Optical through Help in your portal.

KMJ Optical • Reply STOP to opt out

Button **Open portal** · Example values Asha Sharma / ORD-42AB1270

### Order cancelled · `kmj_order_cancelled`

**Order cancelled**

Hello {{1}}, KMJ Optical has cancelled order {{2}}. For questions about the cancellation or a payment, contact the store through Help in your portal.

KMJ Optical • Reply STOP to opt out

Button **Open portal** · Example values Asha Sharma / ORD-42AB1270

### Payment received · `kmj_payment_received`

**Payment received**

Hello {{1}}, KMJ Optical received {{2}} towards bill {{3}}. You can review the bill in Purchases.

KMJ Optical • Reply STOP to opt out

Button **View purchases** · Example values Asha Sharma / ₹2,400 / KMJ-1042

### Payment partially received · `kmj_payment_partial`

**Partial payment received**

Hello {{1}}, KMJ Optical received {{2}}. The remaining balance is {{3}} on bill {{4}}. See Purchases for details.

KMJ Optical • Reply STOP to opt out

Button **Check balance** · Example values Asha Sharma / ₹1,000 / ₹1,400 / KMJ-1042

### Payment balance due · `kmj_payment_reminder`

**Balance reminder**

Hello {{1}}, a balance of {{2}} remains on KMJ Optical bill {{3}}. If you have already paid, please contact the store so we can check the payment.

KMJ Optical • Reply STOP to opt out

Button **Check balance** · Example values Asha Sharma / ₹1,400 / KMJ-1042

### Invoice generated · `kmj_invoice_document`

**Invoice PDF**

Hello {{1}}, your KMJ Optical invoice {{2}} is attached. The bill total is {{3}}. You can review the balance in Purchases.

KMJ Optical • Reply STOP to opt out

Button **View purchases** · Example values Asha Sharma / KMJ-1042 / ₹2,400

### Marketing campaign · `kmj_promotional_offer`

**Store offer**

Hello {{1}}, your KMJ Optical branch has a new offer. Open your portal for the details, terms and end date.

KMJ Optical • Reply STOP to opt out

Button **View offer** · Example values Asha Sharma

### Authentication · `kmj_portal_login`

Meta supplies the verification text, security warning, five-minute expiry and **Copy code** button. The same six digits populate the message and the button. This template never carries a portal link. No reusable code or password is sent.
