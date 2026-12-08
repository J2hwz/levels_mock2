// The consent form shown before anything else (first trial of the timeline in src/experiment/timeline.ts).
//
// The text is the IRB-approved form, levels_consent.docx (UC Berkeley CPHS #2026-11-20195), copied word for word except
// for five slips: "the risk of a breach" (was "the risk breach"), "a graduate student" (was "a(n)"), "the following
// online experiment" (was "the attached"), the closing ")" after "campus servers", and a stray quote after "below".
// Any other change to the wording should go through the IRB first.

export const CONSENT = {
  /** logged with the consent event, so each data file says which form was agreed to */
  id: 'CPHS 2026-11-20195',
  button: 'Proceed',
  html: `<div class="prose consent">
  <p class="consent-header"><b>University of California at Berkeley</b><br>
    <b>Consent to Participate in Research</b><br>
    <b>An online experiment about category and rule learning</b><br>
    CPHS #2026-11-20195</p>

  <h2>Key Information</h2>
  <ul>
    <li>You are being invited to participate in a research study. Participation in research is completely voluntary.</li>
    <li>The purpose of the study is to understand how people categorize objects and use those categories to guide action and learning.</li>
    <li>The study will take a total of 20 minutes and you will be asked to interact with a simulated environment and provide textual responses to questions.</li>
    <li>Risks and/or discomforts may include the risk of a breach of confidentiality.</li>
    <li>You will be paid $6 for your participation in this study. The results from the study may extend our knowledge on category learning and scientific discovery.</li>
  </ul>

  <h2>Introduction and Purpose</h2>
  <p>My name is Joshua Hew. I am a graduate student at the University of California, Berkeley working with my faculty
    advisor, Professor Marina Dubova in the Department of Psychology. We would like to invite you to take part in our
    research study, which concerns how people categorize objects and use those categories to guide action and learning.</p>

  <h2>Procedures</h2>
  <p>If you agree to participate in my research, we will ask you to complete the following online experiment. The
    experiment will involve exploring a browser-based simulated environment and answering a series of open- and
    closed-ended questions about your interactions within the environment. The experiment should take about 20 minutes
    to complete.</p>

  <h2>Benefits</h2>
  <p>You will be paid $6 for your participation in this study. It is hoped that the research will extend our knowledge
    on category learning and scientific discovery.</p>

  <h2>Risks/Discomforts</h2>
  <p>As with all research, there is a chance that confidentiality could be compromised; however, we are taking
    precautions to minimize this risk.</p>

  <h2>Confidentiality</h2>
  <p>Your study data will be handled as confidentially as possible. If results of this study are published or
    presented, individual names and other personally identifiable information will not be used.</p>
  <p>To minimize the risks to confidentiality, we will store all data in a secure private database hosted on an online
    server (an encrypted Google Firebase data base within the UC Berkeley organization). Data from the database will be
    exported to a dataset that the researchers (personnel in the PI's lab) maintain on UC Berkeley storage mechanisms
    (e.g. Google drive, campus servers).</p>
  <p>When the research is completed, we will save the data for possible use in future research done by us or others.
    The same measures described above will be taken to protect confidentiality of this study data.</p>
  <p>Your personal information may be released if required by law. Authorized representatives from the following
    organizations may review your research data for purposes such as monitoring or managing the conduct of this study:</p>
  <ul>
    <li>University of California</li>
  </ul>

  <h2>Compensation</h2>
  <p>You will be paid $6 for your participation in this study.</p>

  <h2>Rights</h2>
  <p><b>Participation in research is completely voluntary</b>. You are free to decline to take part in the experiment.
    You can decline to answer any questions and are free to stop taking part in the project at any time. Whether or not
    you choose to participate, to answer any particular question, or continue participating in the project, there will
    be no penalty to you or loss of benefits to which you are otherwise entitled.</p>

  <h2>Questions</h2>
  <p>If you have any questions about this research, please feel free to contact us. You can reach me, Joshua Hew, at
    <a href="mailto:joshua_hew@berkeley.edu">joshua_hew@berkeley.edu</a>.</p>
  <p>If you have any questions about your rights or treatment as a research participant in this study, please contact
    the University of California at Berkeley’s Committee for Protection of Human Subjects at 510-642-7461, or e-mail
    <a href="mailto:subjects@berkeley.edu">subjects@berkeley.edu</a>.</p>

  <p><b>If you agree to take part in the research, please</b> print a copy of this page to keep for future reference,
    then click on the “Proceed” button below.</p>
  <p><button type="button" id="consent-print" class="jspsych-btn consent-print">Print this page</button></p>
</div>`,
};
