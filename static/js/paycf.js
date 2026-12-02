// Runs only on /pay/cashfree/<order>: hands the payment session to Cashfree's checkout, which redirects back to /pay/return.
(function () {
  var el = document.getElementById("cf-pay"), err = document.getElementById("cf-err");
  try {
    var cf = window.Cashfree({ mode: el.dataset.mode });
    cf.checkout({ paymentSessionId: el.dataset.session, redirectTarget: "_self" });
  } catch (e) { err.hidden = false; }
})();
